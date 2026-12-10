import { open } from 'node:fs/promises'

export const LOG_KEEP_LINES = 200
const ANSI_ESCAPE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[A-Za-z]`, 'g')

export function splitLines(pending: string, chunk: string) {
  const parts = (pending + chunk).split(/\r\n|\r|\n/)
  const rest = parts.pop() ?? ''
  return { lines: parts, rest }
}

export function cleanLine(line: string) {
  return line.replace(ANSI_ESCAPE, '').replace(/\s+$/, '')
}

export class LogTail {
  #offset = 0
  #rest = ''
  lines: string[] = []

  reset() {
    this.#offset = 0
    this.#rest = ''
    this.lines = []
  }

  #push(raw: string) {
    const text = cleanLine(raw)
    if (!text) return
    this.lines.push(text)
    if (this.lines.length > LOG_KEEP_LINES) this.lines.splice(0, this.lines.length - LOG_KEEP_LINES)
  }

  async read(file: string) {
    const handle = await open(file, 'r').catch(() => null)
    if (!handle) return false
    let changed = false
    try {
      const { size } = await handle.stat()
      if (size < this.#offset) this.reset()
      while (this.#offset < size) {
        const length = Math.min(size - this.#offset, 1 << 20)
        const buffer = Buffer.alloc(length)
        const { bytesRead } = await handle.read(buffer, 0, length, this.#offset)
        if (bytesRead <= 0) break
        this.#offset += bytesRead
        const { lines, rest } = splitLines(this.#rest, buffer.subarray(0, bytesRead).toString('utf8'))
        this.#rest = rest
        for (const line of lines) this.#push(line)
        changed = true
      }
    } finally {
      await handle.close()
    }
    return changed
  }

  flush() {
    if (this.#rest) this.#push(this.#rest)
    this.#rest = ''
  }
}
