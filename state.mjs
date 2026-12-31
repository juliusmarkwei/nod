import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export function openState(dir) {
  const file = join(dir, 'state.json')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  chmodSync(dir, 0o700)
  const read = () => {
    try {
      return JSON.parse(readFileSync(file, 'utf8'))
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      return { token: null, chatId: null }
    }
  }
  const save = patch => {
    writeFileSync(`${file}.tmp`, JSON.stringify({ ...read(), ...patch }), { mode: 0o600 })
    renameSync(`${file}.tmp`, file)
  }
  return { read, save }
}
