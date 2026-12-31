export const TELEGRAM = 'https://api.telegram.org'

export interface Message {
  message_id: number
  from?: { id: number }
  chat: { id: number; type: string }
  text?: string
  reply_to_message?: { message_id: number }
}

export interface Tap {
  id: string
  from: { id: number }
  data?: string
  message?: Pick<Message, 'message_id' | 'chat'>
}

export interface Update {
  update_id: number
  message?: Message
  callback_query?: Tap
}

interface Results {
  getMe: { username: string }
  getUpdates: Update[]
  sendMessage: { message_id: number }
  sendDocument: unknown
  editMessageText: unknown
  editMessageReplyMarkup: unknown
  answerCallbackQuery: unknown
}

type Reply<T> = { ok: true; result: T } | { ok: false; description: string; parameters?: { retry_after?: number } }

export class TelegramError extends Error {
  retryAfter?: number

  constructor(message: string, retryAfter?: number) {
    super(message)
    this.retryAfter = retryAfter
  }
}

export type Telegram = ReturnType<typeof createTelegram>

export function createTelegram(token: string | null, base = TELEGRAM) {
  return async function call<M extends keyof Results>(
    method: M,
    params: object = {},
    signal = AbortSignal.timeout(20000),
  ): Promise<Results[M]> {
    const form = params instanceof FormData
    const response = await fetch(`${base}/bot${token}/${method}`, {
      method: 'POST',
      signal,
      headers: form ? undefined : { 'content-type': 'application/json' },
      body: form ? params : JSON.stringify(params),
    })
    const data = (await response.json()) as Reply<Results[M]>
    if (!data.ok) throw new TelegramError(`${method}: ${data.description}`, data.parameters?.retry_after)
    return data.result
  }
}
