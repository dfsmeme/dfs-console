import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs'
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
