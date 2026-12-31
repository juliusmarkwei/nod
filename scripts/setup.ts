import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { setTimeout as sleep } from 'node:timers/promises'
import { HOOK_PORT } from '../config.ts'
import { report } from '../report.ts'
import { openState } from '../state.ts'
import { createTelegram } from '../telegram.ts'

interface Hook {
  type: string
  url?: string
  command?: string
  timeout?: number
}

interface Settings {
  hooks?: Record<string, { matcher?: string; hooks?: Hook[] }[]>
  [key: string]: unknown
}

const root = fileURLToPath(new URL('..', import.meta.url))
const settingsFile = process.env.NOD_SETTINGS ?? join(homedir(), '.claude/settings.json')
const plist = join(homedir(), 'Library/LaunchAgents/local.nod.plist')
const domain = `gui/${userInfo().uid}`
const base = `http://127.0.0.1:${HOOK_PORT}`

export const nodHooks = {
  PermissionRequest: { type: 'http', url: `${base}/permission`, timeout: 86400 },
  PostToolUse: { type: 'http', url: `${base}/finished`, timeout: 5 },
  PostToolUseFailure: { type: 'http', url: `${base}/finished`, timeout: 5 },
}

const isNod = (hook: Hook) => hook.url?.startsWith(base)

export function editHooks(settings: Settings, install: boolean): Settings {
  const hooks = { ...settings.hooks }
  for (const [event, hook] of Object.entries(nodHooks)) {
    const others = (hooks[event] ?? []).filter(group => !group.hooks?.some(isNod))
    hooks[event] = install ? [...others, { hooks: [hook] }] : others
    if (!hooks[event].length) delete hooks[event]
  }
  return { ...settings, hooks }
}

export function writeSettings(install: boolean) {
  if (!existsSync(settingsFile)) {
    if (!install) return
    mkdirSync(dirname(settingsFile), { recursive: true })
    writeFileSync(settingsFile, '{}\n', { mode: 0o600 })
  }
  const file = realpathSync(settingsFile)
  const settings: Settings = JSON.parse(readFileSync(file, 'utf8'))
  const installed = Object.values(settings.hooks ?? {}).flat().some(group => group.hooks?.some(isNod))
  if (!installed) copyFileSync(settingsFile, `${settingsFile}.before-nod`)
  writeFileSync(`${file}.tmp`, `${JSON.stringify(editHooks(settings, install), null, 2)}\n`, { mode: statSync(file).mode })
  renameSync(`${file}.tmp`, file)
}

function stopService() {
  try {
    execFileSync('launchctl', ['bootout', `${domain}/local.nod`], { stdio: 'ignore' })
  } catch {}
}

function startService() {
  const program = [process.execPath, ...process.execArgv, join(root, 'server.ts')]
  mkdirSync(join(root, 'data'), { recursive: true, mode: 0o700 })
  mkdirSync(dirname(plist), { recursive: true })
  writeFileSync(plist, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>local.nod</string>
<key>ProgramArguments</key><array>${program.map(part => `<string>${part}</string>`).join('')}</array>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><true/>
<key>StandardOutPath</key><string>${join(root, 'data/nod.log')}</string>
<key>StandardErrorPath</key><string>${join(root, 'data/nod.log')}</string>
</dict></plist>
`)
  execFileSync('launchctl', ['bootstrap', domain, plist])
}

async function askToken() {
  const output = new Writable({ write: (_chunk, _encoding, done) => done() })
  const prompt = createInterface({ input: process.stdin, output, terminal: true })
  process.stdout.write('Paste the bot token from @BotFather (it stays hidden), then press Enter: ')
  prompt.on('SIGINT', () => process.exit(130))
  const token = (await prompt.question('')).trim()
  prompt.close()
  console.log()
  return token
}

async function startPairing() {
  for (let i = 0; i < 20; i++) {
    const response = await fetch(`${base}/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    }).catch(() => null)
    if (response?.ok) return ((await response.json()) as { code: string }).code
    await sleep(500)
  }
  throw new Error('The Nod service did not start. See data/nod.log')
}

async function install() {
  const token = await askToken()
  if (!/^\d+:[\w-]+$/.test(token)) throw new Error('That is not a bot token. It looks like 123456:ABC...')
  const { username } = await createTelegram(token)('getMe')
  const state = openState(join(root, 'data'))
  stopService()
  state.save({ token, chatId: null })
  startService()
  const code = await startPairing()
  console.log(`\nOpen this link on your iPhone, or on this Mac if Telegram is signed in, and tap Start:\n\n  https://t.me/${username}?start=${code}\n\nWaiting...`)
  for (let i = 0; i < 600 && !state.read().chatId; i++) await sleep(1000)
  if (!state.read().chatId) throw new Error('Not paired within 10 minutes. Run setup again.')
  writeSettings(true)
  console.log('Paired and switched on. Claude will now ask you in Telegram too.')
}

function remove() {
  stopService()
  rmSync(plist, { force: true })
  rmSync(join(root, 'data'), { recursive: true, force: true })
  writeSettings(false)
  console.log('Removed. To retire the bot as well, send /deletebot to @BotFather.')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    if (process.platform !== 'darwin') throw new Error('Nod only runs on macOS for now.')
    await (process.argv.includes('--remove') ? remove() : install())
  } catch (error) {
    report(error)
    process.exit(1)
  }
}
