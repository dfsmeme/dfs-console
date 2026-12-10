import { readFileSync, statSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'
import type { LocateEdit } from './claude-mapping.ts'

const MAX_BYTES = 4 * 1024 * 1024

export function lineOf(content: string, index: number) {
  let line = 1
  for (let i = 0; i < index; i++) if (content.charCodeAt(i) === 10) line++
  return line
}

export function locateEditIn(cwd: string): LocateEdit {
  return (path, before) => {
    try {
      const full = isAbsolute(path) ? path : resolve(cwd, path)
      if (statSync(full).size > MAX_BYTES) return null
      const content = readFileSync(full, 'utf8')
      const index = content.indexOf(before)
      return index < 0 ? null : lineOf(content, index)
    } catch {
      return null
    }
  }
}
