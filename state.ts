import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface State {
  token: string | null
  chatId: number | null
}

export type StateStore = ReturnType<typeof openState>

export function openState(dir: string) {
  const file = join(dir, 'state.json')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  chmodSync(dir, 0o700)
  const read = (): State => {
    try {
      return JSON.parse(readFileSync(file, 'utf8'))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      return { token: null, chatId: null }
    }
  }
  const save = (patch: Partial<State>) => {
    writeFileSync(`${file}.tmp`, JSON.stringify({ ...read(), ...patch }), { mode: 0o600 })
    renameSync(`${file}.tmp`, file)
  }
  return { read, save }
}
