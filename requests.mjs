import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

const clean = text => (typeof text === 'string' ? text.trim().slice(0, 4000) : '')

function decide({ tool, input }, answer) {
  const comment = clean(answer?.comment)
  if (answer?.action === 'deny') {
    const message = comment
      ? `The user reviewed this request in Telegram and declined it. The user's own reply: ${comment}`
      : 'The user reviewed this request in Telegram and declined it.'
    return { behavior: 'deny', message }
  }
  if (answer?.action !== 'allow') return null
  if (tool === 'AskUserQuestion') {
    const answers = {}
    for (const { question } of input.questions) {
      answers[question] = clean(answer.answers?.[question])
      if (!answers[question]) return null
    }
    return { behavior: 'allow', updatedInput: { ...input, answers } }
  }
  if (tool === 'ExitPlanMode') return { behavior: 'allow', updatedInput: input }
  return { behavior: 'allow' }
}

const sameCall = (request, event) =>
  request.session === event.session_id &&
  request.tool === event.tool_name &&
  (request.tool === 'AskUserQuestion'
    ? isDeepStrictEqual(request.input.questions, event.tool_input?.questions)
    : isDeepStrictEqual(request.input, event.tool_input))

export function createRequests() {
  const pending = new Map()
  const notes = []

  return {
    add(event, respond) {
      const request = {
        id: randomUUID(),
        session: event.session_id,
        cwd: event.cwd,
        tool: event.tool_name,
        input: event.tool_input ?? {},
      }
      pending.set(request.id, { request, respond })
      return request
    },
    drop: id => pending.delete(id),
    answer(id, answer) {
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
    finished(event) {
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
