import { realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { sep } from 'node:path'

const BINARY_KEYS = new Set(['data', 'blob'])
const LONGEST_TEXT = 1024 * 1024

function variants(dir: string) {
  const found = new Set([dir])
  try {
    found.add(realpathSync(dir))
  } catch {}
  return [...found].filter(Boolean).sort((a, b) => b.length - a.length)
}

export function pathScrubber(projectDir: string, home = homedir()) {
  const dirs = variants(projectDir)
  const homes = home && home !== sep ? variants(home) : []
  const text = (value: string) => {
    if (value.length > LONGEST_TEXT) return value
    let out = value
    for (const dir of dirs) out = out.split(`${dir}${sep}`).join('').split(dir).join('.')
    for (const place of homes) out = out.split(place).join('~')
    return out
  }
  const walk = (value: unknown, key: string | null): unknown => {
    if (typeof value === 'string') return key !== null && BINARY_KEYS.has(key) ? value : text(value)
    if (Array.isArray(value)) return value.map((item) => walk(item, null))
    if (value && typeof value === 'object')
      return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, walk(item, name)]))
    return value
  }
  return (value: unknown) => walk(value, null)
}
