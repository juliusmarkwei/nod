import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { isQuestion } from './types.ts'
import type { Answer, Decision, HookEvent, HookReply, PermissionRequest } from './types.ts'

type Respond = (reply: HookReply) => void

const clean = (text = '') => text.trim().slice(0, 4000)

function decide(request: PermissionRequest, answer: Answer): Decision | null {
  const comment = clean(answer.comment)
  if (answer.action === 'deny') {
    const message = comment
      ? `The user reviewed this request in Telegram and declined it. The user's own reply: ${comment}`
      : 'The user reviewed this request in Telegram and declined it.'
    return { behavior: 'deny', message }
  }
  if (isQuestion(request)) {
    const answers: Record<string, string> = {}
    for (const { question } of request.input.questions) {
      answers[question] = clean(answer.answers[question])
      if (!answers[question]) return null
    }
    return { behavior: 'allow', updatedInput: { ...request.input, answers } }
  }
  if (request.tool === 'ExitPlanMode') return { behavior: 'allow', updatedInput: request.input }
  return { behavior: 'allow' }
}

const sameCall = (request: PermissionRequest, event: HookEvent) =>
  request.session === event.session_id &&
  request.tool === event.tool_name &&
  (isQuestion(request)
    ? isDeepStrictEqual(request.input.questions, event.tool_input?.questions)
    : isDeepStrictEqual(request.input, event.tool_input))

export type Requests = ReturnType<typeof createRequests>

export function createRequests() {
  const pending = new Map<string, { request: PermissionRequest; respond: Respond }>()
  const notes: { request: PermissionRequest; comment: string }[] = []

  return {
    add(event: HookEvent, respond: Respond) {
      const request: PermissionRequest = {
        id: randomUUID(),
        session: event.session_id,
        cwd: event.cwd,
        tool: event.tool_name,
        input: event.tool_input ?? {},
      }
      pending.set(request.id, { request, respond })
      return request
    },
    drop: (id: string) => pending.delete(id),
    answer(id: string, answer: Answer) {
      const entry = pending.get(id)
      if (!entry) return 'gone'
      const decision = decide(entry.request, answer)
      if (!decision) return 'invalid'
      pending.delete(id)
      const comment = clean(answer.comment)
      if (decision.behavior === 'allow' && comment) notes.push({ request: entry.request, comment })
      entry.respond({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } })
      return 'ok'
    },
    finished(event: HookEvent): HookReply {
      const answeredInTerminal = [...pending.values()].find(({ request }) => sameCall(request, event))
      answeredInTerminal?.respond({})
      const index = notes.findIndex(({ request }) => sameCall(request, event))
      if (index === -1) return {}
      const [{ comment }] = notes.splice(index, 1)
      return {
        hookSpecificOutput: {
          hookEventName: event.hook_event_name,
          additionalContext: `The user approved this in Telegram and added: ${comment}`,
        },
      }
    },
  }
}
