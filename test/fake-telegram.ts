import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Update } from '../telegram.ts'

interface Params {
  text: string
  raw: string
  reply_markup: { inline_keyboard: { text: string; callback_data: string }[][] }
}

export interface Call {
  method: string
  params: Params
  messageId: number
}

export async function fakeTelegram() {
  const calls: Call[] = []
  const updates: Update[] = []
  let nextId = 100
  let stalls = 0
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const method = req.url?.split('/').pop() ?? ''
    const json = req.headers['content-type']?.startsWith('application/json')
    const params = json ? JSON.parse(body) : { raw: body }
    let result: unknown = true
    if (method === 'getUpdates' && stalls-- > 0) return
    if (method === 'getUpdates') {
      for (let i = 0; i < 20 && !updates.length; i++) await new Promise(resolve => setTimeout(resolve, 5))
      result = updates.splice(0)
    } else {
      const messageId = nextId++
      if (method === 'sendMessage') result = { message_id: messageId }
      calls.push({ method, params, messageId })
    }
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ ok: true, result }))
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const push = (update: Omit<Update, 'update_id'>) => updates.push({ update_id: nextId++, ...update })
  const who = (id: number) => ({ from: { id }, chat: { id, type: 'private' } })
  const find = async (match: (call: Call) => boolean | undefined, tries = 200) => {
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
    base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    text: (text: string, { user = 7, replyTo }: { user?: number; replyTo?: number } = {}) =>
      push({ message: { ...who(user), message_id: nextId++, text, reply_to_message: replyTo ? { message_id: replyTo } : undefined } }),
    tap: (card: Call, label: string, user = 7) => {
      const button = card.params.reply_markup.inline_keyboard.flat().find(({ text }) => text.includes(label))
      push({ callback_query: { id: 'q', from: { id: user }, data: button?.callback_data, message: { message_id: card.messageId, chat: who(user).chat } } })
    },
    close: () => { server.close(); server.closeAllConnections() },
  }
}
