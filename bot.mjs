import { randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { details, isLong, render } from './card.mjs'

const PAIR_MS = 10 * 60 * 1000
// Idle connections to Telegram can die silently, so this bounds how long a tap can go unseen.
const POLL_SECONDS = 10

export function createBot({ call, requests, state }) {
  const cards = new Map()
  const stopped = new AbortController()
  let { chatId } = state.read()
  let pairing = null

  const say = text => call('sendMessage', { chat_id: chatId, text })

  async function sendFile(text, name) {
    const form = new FormData()
    form.set('chat_id', String(chatId))
    form.set('document', new Blob([text], { type: 'text/plain' }), name)
    await call('sendDocument', form)
  }

  async function update(card) {
    if (!card.messageId) return
    await call('editMessageText', { chat_id: chatId, message_id: card.messageId, ...render(card) })
  }

  async function close(id, outcome) {
    const card = cards.get(id)
    if (!card) return
    cards.delete(id)
    card.outcome = outcome
    await update(card)
  }

  async function send(request) {
    const card = { request, step: 0, answers: {}, picked: new Set(), comment: '', outcome: null }
    cards.set(request.id, card)
    if (isLong(request)) await sendFile(details(request), 'request.txt')
    const sentOutcome = card.outcome
    const { message_id } = await call('sendMessage', { chat_id: chatId, ...render(card) })
    card.messageId = message_id
    if (card.outcome !== sentOutcome) await update(card)
  }

  async function resolve(card, action) {
    const { id } = card.request
    const result = requests.answer(id, { action, comment: card.comment, answers: card.answers })
    const done = card.request.tool === 'AskUserQuestion' ? ['✅ Answered', '❌ Skipped'] : ['✅ Approved', '❌ Denied']
    await close(id, result === 'ok' ? done[action === 'allow' ? 0 : 1] : 'Already closed on your Mac')
  }

  async function answerStep(card, answer) {
    const { questions } = card.request.input
    card.answers[questions[card.step].question] = answer
    card.step += 1
    card.picked = new Set()
    await (card.step === questions.length ? resolve(card, 'allow') : update(card))
  }

  async function onTap({ id, data = '', message }) {
    const [requestId, action] = data.split(':')
    const card = cards.get(requestId)
    if (!card) {
      await call('answerCallbackQuery', { callback_query_id: id, text: 'This request is already closed.' })
      if (message) await call('editMessageReplyMarkup', { chat_id: chatId, message_id: message.message_id })
      return
    }
    call('answerCallbackQuery', { callback_query_id: id }).catch(error => console.error(error.message))
    if (action === 'allow' || action === 'deny') return resolve(card, action)
    const [kind, step, index] = action.split('.')
    if (Number(step) !== card.step) return
    const { options, multiSelect } = card.request.input.questions[card.step]
    if (kind === 'pick' && !multiSelect) return answerStep(card, options[index].label)
    if (kind === 'pick') {
      if (!card.picked.delete(Number(index))) card.picked.add(Number(index))
      return update(card)
    }
    if (!card.picked.size) return
    return answerStep(card, options.filter((_, i) => card.picked.has(i)).map(({ label }) => label).join(', '))
  }

  async function onText({ text, reply_to_message: replied }) {
    const open = [...cards.values()]
    const card = replied ? open.find(({ messageId }) => messageId === replied.message_id) : open.length === 1 && open[0]
    if (!card) {
      return say(open.length ? 'Reply to the request you mean, so I know which one this is for.' : 'Nothing is waiting for you right now.')
    }
    if (card.request.tool === 'AskUserQuestion') return answerStep(card, text)
    card.comment = text
    return update(card)
  }

  async function onUpdate({ message, callback_query: tap }) {
    const from = (tap ?? message)?.from?.id
    const chat = (tap?.message ?? message)?.chat
    if (!from || chat?.type !== 'private') return
    if (pairing && Date.now() < pairing.expires && message?.text === `/start ${pairing.code}`) {
      pairing = null
      chatId = from
      state.save({ chatId })
      return say('Paired. Claude’s requests will show up here.')
    }
    if (from !== chatId) return
    if (tap) return onTap(tap)
    if (message.text && !message.text.startsWith('/')) return onText(message)
  }

  async function run() {
    let offset
    while (!stopped.signal.aborted) {
      try {
        const updates = await call(
          'getUpdates',
          { offset, timeout: POLL_SECONDS, allowed_updates: ['message', 'callback_query'] },
          AbortSignal.any([stopped.signal, AbortSignal.timeout((POLL_SECONDS + 4) * 1000)]),
        )
        for (const item of updates) {
          offset = item.update_id + 1
          await onUpdate(item).catch(error => console.error(error.message))
        }
      } catch (error) {
        if (stopped.signal.aborted) return
        console.error(new Date().toISOString(), error.message)
        if (error.name === 'TimeoutError') continue
        await sleep((error.retryAfter ?? 3) * 1000, null, { signal: stopped.signal }).catch(() => {})
      }
    }
  }

  return {
    run,
    send,
    close,
    stop: () => stopped.abort(),
    isPaired: () => Boolean(chatId),
    startPairing() {
      pairing = { code: randomBytes(18).toString('base64url'), expires: Date.now() + PAIR_MS }
      return pairing.code
    },
  }
}
