import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export function readUpdateObject(file: string): Record<string, unknown> {
  try {
    const value = JSON.parse(readFileSync(file, 'utf8')) as unknown
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

export function writeUpdateFile(file: string, record: object) {
  try {
    mkdirSync(dirname(file), { recursive: true })
    const staging = `${file}.tmp`
    writeFileSync(staging, `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 })
    renameSync(staging, file)
    return null
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}
