import { basename } from 'node:path'

const PREVIEW = 2800
const escape = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function details({ tool, input }) {
  if (tool === 'Bash') return input.command
  if (tool === 'Write') return `${input.file_path}\n\n${input.content}`
  if (tool === 'Edit') {
    const scope = input.replace_all ? ' (every match)' : ''
    return `${input.file_path}${scope}\n\nREMOVE:\n${input.old_string}\n\nADD:\n${input.new_string}`
  }
  if (tool === 'ExitPlanMode' && input.plan) return input.plan
  return JSON.stringify(input, null, 2)
}

export const isLong = request => request.tool !== 'AskUserQuestion' && details(request).length > PREVIEW

function questionBody({ request, step, answers }) {
  const { questions } = request.input
  const done = questions.slice(0, step).map(({ question }) => `${escape(question)}\n→ <b>${escape(answers[question])}</b>`)
  const current = questions[step]
  if (!current) return done.join('\n\n')
  const options = current.options.map(({ label, description }) => `• <b>${escape(label)}</b>${description ? `: ${escape(description)}` : ''}`)
  return [...done, `<b>${escape(current.question)}</b>\n${options.join('\n')}`, 'Tap an option, or send your own answer.'].join('\n\n')
}

function permissionBody({ request, comment, outcome }) {
  const text = details(request)
  return [
    request.tool === 'Bash' && request.input.description && escape(request.input.description),
    `<pre>${escape(text.slice(0, PREVIEW))}</pre>`,
    text.length > PREVIEW && '⚠️ Cut short here. The attached file has all of it.',
    comment ? `💬 ${escape(comment)}` : !outcome && 'To add a comment, send it before you tap a button.',
  ].filter(Boolean).join('\n\n')
}

function keyboard({ request, step, picked }) {
  const button = (text, action) => ({ text, callback_data: `${request.id}:${action}` })
  if (request.tool !== 'AskUserQuestion') return [[button('❌ Deny', 'deny'), button('✅ Approve', 'allow')]]
  const { options, multiSelect } = request.input.questions[step]
  const rows = options.map(({ label }, index) => [
    button(`${multiSelect ? (picked.has(index) ? '☑️ ' : '⬜️ ') : ''}${label}`, `pick.${step}.${index}`),
  ])
  if (multiSelect) rows.push([button('Done', `done.${step}`)])
  return [...rows, [button('Skip', 'deny')]]
}

export function render(card) {
  const { request, outcome } = card
  const asking = request.tool === 'AskUserQuestion'
  const title = asking ? 'Claude has a question' : request.tool === 'ExitPlanMode' ? 'Approve this plan?' : `Allow ${request.tool}?`
  const parts = [
    `<b>${escape(basename(request.cwd))}: ${escape(title)}</b>\n<code>${escape(request.cwd)}</code>`,
    asking ? questionBody(card) : permissionBody(card),
    outcome && `<b>${outcome}</b>`,
  ]
  return {
    text: parts.filter(Boolean).join('\n\n'),
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    reply_markup: { inline_keyboard: outcome ? [] : keyboard(card) },
  }
}
