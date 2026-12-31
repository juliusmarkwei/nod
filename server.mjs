import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { createBot } from './bot.mjs'
import { HOOK_PORT } from './config.mjs'
import { guard, HttpError, readJson, sendJson } from './http.mjs'
import { createRequests } from './requests.mjs'
import { openState } from './state.mjs'
import { createTelegram } from './telegram.mjs'

export function createNod({ dataDir, telegramBase }) {
  const state = openState(dataDir)
  const requests = createRequests()
  const bot = createBot({ call: createTelegram(state.read().token, telegramBase), requests, state })
  const report = error => console.error(error.message)

  const server = createServer(guard(async (req, res) => {
    if (!/^(127\.0\.0\.1|localhost):\d+$/.test(req.headers.host ?? '')) throw new HttpError(403, 'Local only')
    if (req.method !== 'POST') throw new HttpError(405, 'POST only')
    const body = await readJson(req)
    if (req.url === '/permission') {
      if (!bot.isPaired()) return sendJson(res, 200, {})
      const request = requests.add(body, decision => sendJson(res, 200, decision))
      res.on('close', () => {
        if (requests.drop(request.id)) bot.close(request.id, 'Closed on your Mac').catch(report)
      })
      return bot.send(request).catch(report)
    }
    if (req.url === '/finished') return sendJson(res, 200, requests.finished(body))
    if (req.url === '/pair') return sendJson(res, 200, { code: bot.startPairing() })
    throw new HttpError(404, 'Not found')
  }))
  server.requestTimeout = 0
  return { server, bot }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { server, bot } = createNod({ dataDir: fileURLToPath(new URL('data', import.meta.url)) })
  server.listen(HOOK_PORT, '127.0.0.1', () => console.log(`nod: listening on ${HOOK_PORT}`))
  bot.run()
}
