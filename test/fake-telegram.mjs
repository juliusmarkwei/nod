import { createServer } from 'node:http'

export async function fakeTelegram() {
  const calls = []
  const updates = []
  let nextId = 100
  let stalls = 0
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const method = req.url.split('/').pop()
    const json = req.headers['content-type']?.startsWith('application/json')
    const params = json ? JSON.parse(body) : { raw: body }
    let result = true
    if (method === 'getUpdates' && stalls-- > 0) return
    if (method === 'getUpdates') {
      for (let i = 0; i < 20 && !updates.length; i++) await new Promise(resolve => setTimeout(resolve, 5))
      result = updates.splice(0)
    } else {
      if (method === 'sendMessage') result = { message_id: nextId++ }
      calls.push({ method, params, messageId: result.message_id })
    }
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ ok: true, result }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const push = update => updates.push({ update_id: nextId++, ...update })
  const who = id => ({ from: { id }, chat: { id, type: 'private' } })
  const find = async (match, tries = 200) => {
    for (let i = 0; i < tries; i++) {
      const found = calls.find(match)
      if (found) return found
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    throw new Error('Telegram never got the expected call')
  }
  return {
    calls,
    find,
    stallNextPoll: () => { stalls = 1 },
    base: `http://127.0.0.1:${server.address().port}`,
    text: (text, { user = 7, replyTo } = {}) =>
      push({ message: { ...who(user), text, reply_to_message: replyTo && { message_id: replyTo } } }),
    tap: (card, label, user = 7) => {
      const button = card.params.reply_markup.inline_keyboard.flat().find(({ text }) => text.includes(label))
      push({ callback_query: { id: 'q', from: { id: user }, data: button.callback_data, message: { message_id: card.messageId, chat: who(user).chat } } })
    },
    close: () => { server.close(); server.closeAllConnections() },
  }
}
