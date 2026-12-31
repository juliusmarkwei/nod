import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createBot } from '../bot.mjs'
import { createRequests } from '../requests.mjs'
import { openState } from '../state.mjs'
import { createTelegram } from '../telegram.mjs'
import { fakeTelegram } from './fake-telegram.mjs'

test('a dead connection delays an answer by seconds, not a minute', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'nod-'))
  const state = openState(dataDir)
  state.save({ token: '1:x', chatId: 7 })
  const telegram = await fakeTelegram()
  const requests = createRequests()
  const bot = createBot({ call: createTelegram('1:x', telegram.base), requests, state })
  t.after(() => { bot.stop(); telegram.close(); rmSync(dataDir, { recursive: true }) })
  telegram.stallNextPoll()
  bot.run()
  const started = Date.now()
  const answered = new Promise(resolve => {
    const event = { session_id: 's', cwd: '/x/shop', tool_name: 'Bash', tool_input: { command: 'ls' } }
    bot.send(requests.add(event, resolve))
  })
  telegram.tap(await telegram.find(({ method }) => method === 'sendMessage'), 'Approve')
  assert.equal((await answered).hookSpecificOutput.decision.behavior, 'allow')
  assert.ok(Date.now() - started < 16000)
})
