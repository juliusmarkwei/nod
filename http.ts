import type { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from 'node:http'

const MAX_BODY = 20 * 1024 * 1024

export class HttpError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export async function readJson<T>(req: IncomingMessage): Promise<T> {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new HttpError(415, 'JSON only')
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY) throw new HttpError(413, 'Too large')
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new HttpError(400, 'Invalid JSON')
  }
}

export function sendJson(res: ServerResponse, status: number, body: object, headers: OutgoingHttpHeaders = {}) {
  if (res.destroyed || res.writableEnded) return
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers })
  res.end(JSON.stringify(body))
}

type Handler = (req: IncomingMessage, res: ServerResponse) => Promise<void>

export const guard = (handler: Handler): Handler => async (req, res) => {
  try {
    await handler(req, res)
  } catch (error) {
    if (error instanceof HttpError) return sendJson(res, error.status, { error: error.message })
    console.error(error)
    sendJson(res, 500, { error: 'Server error' })
  }
}
