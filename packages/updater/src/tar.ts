import { closeSync, fstatSync, mkdirSync, openSync, readSync, statSync, writeSync } from 'node:fs'
import { dirname, join } from 'node:path'

const BLOCK = 512
const CHUNK = 1024 * 1024
const NAME = /^[A-Za-z0-9][A-Za-z0-9._+-]*(?:\/[A-Za-z0-9][A-Za-z0-9._+-]*)*$/

export interface TarEntry {
  name: string
  size: number
  offset: number
}

export class TarError extends Error {}

function octal(value: number, width: number) {
  return `${value.toString(8).padStart(width - 1, '0')}\0`
}

function header(name: string, size: number, mtime: number) {
  if (Buffer.byteLength(name) > 100 || !NAME.test(name)) throw new TarError(name)
  const block = Buffer.alloc(BLOCK)
  block.write(name, 0, 100, 'utf8')
  block.write(octal(0o644, 8), 100, 'ascii')
  block.write(octal(0, 8), 108, 'ascii')
  block.write(octal(0, 8), 116, 'ascii')
  block.write(octal(size, 12), 124, 'ascii')
  block.write(octal(Math.floor(mtime / 1000), 12), 136, 'ascii')
  block.write('        ', 148, 'ascii')
  block.write('0', 156, 'ascii')
  block.write('ustar\0', 257, 'ascii')
  block.write('00', 263, 'ascii')
  let sum = 0
  for (const byte of block) sum += byte
  block.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii')
  return block
}

export function writeTar(out: string, entries: readonly { name: string; file: string }[], mtime = Date.now()) {
  const fd = openSync(out, 'wx', 0o644)
  try {
    const buffer = Buffer.alloc(CHUNK)
    for (const entry of entries) {
      const size = statSync(entry.file).size
      writeSync(fd, header(entry.name, size, mtime))
      const input = openSync(entry.file, 'r')
      try {
        let done = 0
        while (done < size) {
          const read = readSync(input, buffer, 0, Math.min(CHUNK, size - done), done)
          if (read <= 0) throw new TarError(entry.file)
          writeSync(fd, buffer, 0, read)
          done += read
        }
      } finally {
        closeSync(input)
      }
      const pad = (BLOCK - (size % BLOCK)) % BLOCK
      if (pad) writeSync(fd, Buffer.alloc(pad))
    }
    writeSync(fd, Buffer.alloc(BLOCK * 2))
  } finally {
    closeSync(fd)
  }
}

function field(block: Buffer, start: number, length: number) {
  const end = block.indexOf(0, start)
  return block.toString('utf8', start, end < 0 || end > start + length ? start + length : end)
}

function checksumOk(block: Buffer) {
  const stored = Number.parseInt(field(block, 148, 8).trim(), 8)
  let sum = 0
  for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 32 : (block[i] as number)
  return stored === sum
}

export function listTar(file: string): TarEntry[] {
  const fd = openSync(file, 'r')
  try {
    const total = fstatSync(fd).size
    const entries: TarEntry[] = []
    const block = Buffer.alloc(BLOCK)
    let position = 0
    while (position + BLOCK <= total) {
      if (readSync(fd, block, 0, BLOCK, position) !== BLOCK) throw new TarError(file)
      if (block.every((byte) => byte === 0)) return entries
      if (!checksumOk(block) || field(block, 257, 6) !== 'ustar') throw new TarError(file)
      const type = field(block, 156, 1) || '0'
      const name = field(block, 0, 100)
      const size = Number.parseInt(field(block, 124, 12).trim() || '0', 8)
      if (!Number.isSafeInteger(size) || size < 0) throw new TarError(name)
      if (type !== '0' || !NAME.test(name)) throw new TarError(name)
      if (position + BLOCK + size > total) throw new TarError(name)
      entries.push({ name, size, offset: position + BLOCK })
      position += BLOCK + Math.ceil(size / BLOCK) * BLOCK
    }
    throw new TarError(file)
  } finally {
    closeSync(fd)
  }
}

export function extractTar(file: string, dir: string, allowed: (name: string) => boolean) {
  const entries = listTar(file)
  const bad = entries.find((entry) => !allowed(entry.name))
  if (bad) throw new TarError(bad.name)
  const fd = openSync(file, 'r')
  try {
    const buffer = Buffer.alloc(CHUNK)
    for (const entry of entries) {
      const target = join(dir, entry.name)
      mkdirSync(dirname(target), { recursive: true })
      const output = openSync(target, 'wx', 0o644)
      try {
        let done = 0
        while (done < entry.size) {
          const read = readSync(fd, buffer, 0, Math.min(CHUNK, entry.size - done), entry.offset + done)
          if (read <= 0) throw new TarError(entry.name)
          writeSync(output, buffer, 0, read)
          done += read
        }
      } finally {
        closeSync(output)
      }
    }
  } finally {
    closeSync(fd)
  }
  return entries
}
