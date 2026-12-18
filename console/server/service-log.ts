import { appendFileSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const SERVICE_LOG_FILE = 'console.log'

export const SERVICE_LOG_MAX_BYTES = 10 * 1024 * 1024

export function serviceLogPath(dataDir: string) {
  return join(dataDir, 'logs', SERVICE_LOG_FILE)
}

export function appendServiceLog(file: string, text: string, maxBytes = SERVICE_LOG_MAX_BYTES) {
  try {
    if (statSync(file).size + Buffer.byteLength(text) > maxBytes) renameSync(file, `${file}.1`)
  } catch {}
  appendFileSync(file, text, { mode: 0o600 })
}

export function mirrorOutputToLog(dataDir: string) {
  const file = serviceLogPath(dataDir)
  mkdirSync(join(dataDir, 'logs'), { recursive: true, mode: 0o700 })
  for (const stream of [process.stdout, process.stderr]) {
    const write = stream.write.bind(stream) as (...args: unknown[]) => boolean
    stream.write = ((chunk: unknown, ...rest: unknown[]) => {
      try {
        appendServiceLog(file, typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString('utf8'))
      } catch {}
      return write(chunk, ...rest)
    }) as typeof stream.write
  }
}

function failureFile(dataDir: string, id: string) {
  return join(dataDir, 'logs', `opening-${id}.txt`)
}

export function reportOpeningFailure(dataDir: string, message: string) {
  const id = process.env.DFS_DESKTOP_START_ID
  if (!id || !/^[0-9a-f]{32}$/.test(id)) return
  try {
    writeFileSync(failureFile(dataDir, id), message, { mode: 0o600, flag: 'wx' })
  } catch {}
}

export function takeOpeningFailure(dataDir: string, id: string) {
  const file = failureFile(dataDir, id)
  try {
    const message = readFileSync(file, 'utf8')
    rmSync(file, { force: true })
    return message
  } catch {
    return null
  }
}
