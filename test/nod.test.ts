import assert from 'node:assert/strict'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { editHooks, nodHooks } from '../scripts/setup.ts'
import { createNod } from '../server.ts'
import { openState } from '../state.ts'
import type { HookReply, Question } from '../types.ts'
import { fakeTelegram } from './fake-telegram.ts'

async function start(t: TestContext, chatId: number | null = 7) {
  const dataDir = mkdtempSync(join(tmpdir(), 'nod-'))
  const state = openState(dataDir)
  state.save({ token: '1:x', chatId })
  const telegram = await fakeTelegram()
  const { server, bot } = createNod({ dataDir, telegramBase: telegram.base })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  bot.run()
  t.after(() => {
    bot.stop()
    server.close()
    server.closeAllConnections()
    telegram.close()
    rmSync(dataDir, { recursive: true })
  })
  const hook = async (path: string, body: object, signal?: AbortSignal) => {
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, {
      method: 'POST', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    })
    return (await response.json()) as HookReply & { code?: string }
  }
  const card = (text: string) => telegram.find(({ method, params }) => method === 'sendMessage' && params.text.includes(text))
  const edited = (text: string) => telegram.find(({ method, params }) => method === 'editMessageText' && params.text.includes(text))
  return { hook, telegram, state, card, edited }
}

const bash = { session_id: 's', cwd: '/x/shop', tool_name: 'Bash', tool_input: { command: 'cat <a> && ls' } }
const ask = (questions: Question[]) => ({ ...bash, tool_name: 'AskUserQuestion', tool_input: { questions } })
const decision = ({ hookSpecificOutput }: HookReply) => {
  assert.ok(hookSpecificOutput?.decision)
  return hookSpecificOutput.decision
}

test('approves, with a comment passed on after the tool runs', async t => {
  const { hook, telegram, card, edited } = await start(t)
  const held = hook('/permission', bash)
  const message = await card('shop: Allow Bash?')
  assert.match(message.params.text, /cat &lt;a&gt; &amp;&amp; ls/)
  telegram.text('then run tests')
  await edited('then run tests')
  telegram.tap(message, 'Approve')
  assert.deepEqual(decision(await held), { behavior: 'allow' })
  assert.deepEqual((await edited('Approved')).params.reply_markup.inline_keyboard, [])
  const after = await hook('/finished', { ...bash, hook_event_name: 'PostToolUse' })
  assert.match(after.hookSpecificOutput?.additionalContext ?? '', /then run tests/)
})

test('denies with a comment', async t => {
  const { hook, telegram, card, edited } = await start(t)
  const held = hook('/permission', bash)
  const message = await card('Allow Bash?')
  telegram.text('use pnpm', { replyTo: message.messageId })
  await edited('use pnpm')
  telegram.tap(message, 'Deny')
  const denied = decision(await held)
  assert.ok(denied.behavior === 'deny')
  assert.match(denied.message, /use pnpm/)
})

test('steps through single, multiple-choice and typed answers', async t => {
  const { hook, telegram, card, edited } = await start(t)
  const options = [{ label: 'Red' }, { label: 'Blue' }, { label: 'Green' }]
  const event = ask([
    { question: 'One?', options }, { question: 'Many?', options, multiSelect: true }, { question: 'Typed?', options },
  ])
  const held = hook('/permission', event)
  const first = await card('One?')
  telegram.tap(first, 'Blue')
  const second = { ...(await edited('Many?')), messageId: first.messageId }
  telegram.tap(first, 'Red')
  telegram.tap(second, 'Red')
  telegram.tap(second, 'Green')
  telegram.tap(second, 'Done')
  await edited('Typed?')
  telegram.text('Teal')
  const allowed = decision(await held)
  assert.ok(allowed.behavior === 'allow')
  assert.deepEqual(allowed.updatedInput, {
    ...event.tool_input, answers: { 'One?': 'Blue', 'Many?': 'Red, Green', 'Typed?': 'Teal' },
  })
  await edited('Answered')
})

test('closes the message when it is handled on the Mac, and late taps do nothing', async t => {
  const { hook, telegram, card, edited } = await start(t)
  const controller = new AbortController()
  hook('/permission', bash, controller.signal).catch(() => {})
  const message = await card('Allow Bash?')
  controller.abort()
  await edited('Closed on your Mac')
  telegram.tap(message, 'Approve')
  await telegram.find(({ method, params }) => method === 'answerCallbackQuery' && params.text?.includes('already closed'))
  const other = { ...bash, tool_input: { command: 'pwd' } }
  const held = hook('/permission', other)
  await card('pwd')
  await hook('/finished', { ...other, hook_event_name: 'PostToolUse' })
  assert.deepEqual(await held, {})
})

test('ignores everyone except the paired user', async t => {
  const { hook, telegram, card } = await start(t)
  let answered = false
  const held = hook('/permission', bash).then(result => { answered = true; return result })
  const message = await card('Allow Bash?')
  telegram.tap(message, 'Approve', 666)
  telegram.text('/start guess', { user: 666 })
  await sleep(150)
  assert.equal(answered, false)
  telegram.tap(message, 'Deny')
  assert.equal(decision(await held).behavior, 'deny')
})

test('pairs only with the current code, once', async t => {
  const { hook, telegram, state, card } = await start(t, null)
  assert.deepEqual(await hook('/permission', bash), {})
  const { code } = await hook('/pair', {})
  telegram.text('/start wrong', { user: 666 })
  telegram.text(`/start ${code}`, { user: 42 })
  await card('Paired')
  telegram.text(`/start ${code}`, { user: 666 })
  await sleep(150)
  assert.equal(state.read().chatId, 42)
})

test('asks which request a comment is for when several are open', async t => {
  const { hook, telegram, card } = await start(t)
  hook('/permission', bash).catch(() => {})
  hook('/permission', { ...bash, tool_input: { command: 'pwd' } }).catch(() => {})
  await Promise.all([card('ls'), card('pwd')])
  telegram.text('no')
  await card('Reply to the request you mean')
})

test('sends the full text as a file when it is too long to show', async t => {
  const { hook, telegram, card } = await start(t)
  hook('/permission', { ...bash, tool_input: { command: `${'x'.repeat(5000)}END` } }).catch(() => {})
  const message = await card('Cut short here')
  assert.ok(message.params.text.length < 4096)
  assert.match(telegram.calls.find(({ method }) => method === 'sendDocument')?.params.raw ?? '', /xEND/)
})

test('installing twice adds one hook, and removing restores the settings', () => {
  const before = { model: 'opus', hooks: { PostToolUse: [{ hooks: [{ type: 'command', command: 'x' }] }] } }
  const installed = editHooks(editHooks(before, true), true)
  assert.equal(installed.hooks?.PostToolUse.length, 2)
  assert.deepEqual(installed.hooks?.PermissionRequest, [{ hooks: [nodHooks.PermissionRequest] }])
  assert.deepEqual(editHooks(installed, false), before)
})

test('creates missing settings, and keeps symlinks and file permissions', t => {
  const dir = mkdtempSync(join(tmpdir(), 'nod-'))
  t.after(() => rmSync(dir, { recursive: true }))
  const setup = new URL('../scripts/setup.ts', import.meta.url).href
  const write = (file: string, install: boolean) => execFileSync(
    process.execPath,
    [...process.execArgv.filter(flag => flag !== '--test'), '--input-type=module', '-e', `import { writeSettings } from ${JSON.stringify(setup)}; writeSettings(${install})`],
    { env: { ...process.env, NOD_SETTINGS: file } },
  )
  const fresh = join(dir, 'new/settings.json')
  write(fresh, false)
  assert.equal(existsSync(fresh), false)
  write(fresh, true)
  assert.ok(JSON.parse(readFileSync(fresh, 'utf8')).hooks.PermissionRequest)
  const real = join(dir, 'dotfiles.json')
  const link = join(dir, 'settings.json')
  writeFileSync(real, '{"model":"opus"}', { mode: 0o600 })
  symlinkSync(real, link)
  write(link, true)
  assert.ok(lstatSync(link).isSymbolicLink())
  assert.equal(statSync(real).mode & 0o777, 0o600)
  write(link, false)
  assert.deepEqual(JSON.parse(readFileSync(real, 'utf8')), { model: 'opus', hooks: {} })
})
