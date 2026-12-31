import { basename } from 'node:path'
import { isQuestion } from './types.ts'
import type { PermissionRequest, QuestionRequest, ToolRequest } from './types.ts'

export interface Card<R extends PermissionRequest = PermissionRequest> {
  request: R
  messageId?: number
  step: number
  answers: Record<string, string>
  picked: Set<number>
  comment: string
  outcome: string | null
}

export const isQuestionCard = (card: Card): card is Card<QuestionRequest> => isQuestion(card.request)

const PREVIEW = 2800
const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function details({ tool, input }: ToolRequest) {
  if (tool === 'Bash' && input.command) return input.command
  if (tool === 'Write') return `${input.file_path}\n\n${input.content}`
  if (tool === 'Edit') {
    const scope = input.replace_all ? ' (every match)' : ''
    return `${input.file_path}${scope}\n\nREMOVE:\n${input.old_string}\n\nADD:\n${input.new_string}`
  }
  if (tool === 'ExitPlanMode' && input.plan) return input.plan
  return JSON.stringify(input, null, 2)
}

export const isLong = (request: ToolRequest) => details(request).length > PREVIEW

function questionBody({ request, step, answers }: Card<QuestionRequest>) {
  const { questions } = request.input
  const done = questions.slice(0, step).map(({ question }) => `${escape(question)}\n→ <b>${escape(answers[question])}</b>`)
  const current = questions[step]
  if (!current) return done.join('\n\n')
  const options = current.options.map(({ label, description }) => `• <b>${escape(label)}</b>${description ? `: ${escape(description)}` : ''}`)
  return [...done, `<b>${escape(current.question)}</b>\n${options.join('\n')}`, 'Tap an option, or send your own answer.'].join('\n\n')
}

function permissionBody({ request, comment, outcome }: Card) {
  const text = details(request)
  return [
    request.tool === 'Bash' && request.input.description && escape(request.input.description),
    `<pre>${escape(text.slice(0, PREVIEW))}</pre>`,
    text.length > PREVIEW && '⚠️ Cut short here. The attached file has all of it.',
    comment ? `💬 ${escape(comment)}` : !outcome && 'To add a comment, send it before you tap a button.',
  ].filter(Boolean).join('\n\n')
}

function keyboard({ request, step, picked }: Card) {
  const button = (text: string, action: string) => ({ text, callback_data: `${request.id}:${action}` })
  if (!isQuestion(request)) return [[button('❌ Deny', 'deny'), button('✅ Approve', 'allow')]]
  const { options, multiSelect } = request.input.questions[step]
  const rows = options.map(({ label }, index) => [
    button(`${multiSelect ? (picked.has(index) ? '☑️ ' : '⬜️ ') : ''}${label}`, `pick.${step}.${index}`),
  ])
  if (multiSelect) rows.push([button('Done', `done.${step}`)])
  return [...rows, [button('Skip', 'deny')]]
}

export function render(card: Card) {
  const { request, outcome } = card
  const title = isQuestion(request) ? 'Claude has a question' : request.tool === 'ExitPlanMode' ? 'Approve this plan?' : `Allow ${request.tool}?`
  const parts = [
    `<b>${escape(basename(request.cwd))}: ${escape(title)}</b>\n<code>${escape(request.cwd)}</code>`,
    isQuestionCard(card) ? questionBody(card) : permissionBody(card),
    outcome && `<b>${outcome}</b>`,
  ]
  return {
    text: parts.filter(Boolean).join('\n\n'),
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    reply_markup: { inline_keyboard: outcome ? [] : keyboard(card) },
  }
}
