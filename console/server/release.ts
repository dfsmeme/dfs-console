import { readFileSync } from 'node:fs'

export function releaseOf(file: URL | string = new URL('../../../version.json', import.meta.url)) {
  try {
    const value = JSON.parse(readFileSync(file, 'utf8')) as { version?: unknown; build?: unknown }
    if (typeof value.version !== 'string' || typeof value.build !== 'string') return null
    if (!/^[\w.+-]+$/.test(value.version) || !/^[\w.+-]+$/.test(value.build)) return null
    return `${value.version}+${value.build}`
  } catch {
    return null
  }
}
