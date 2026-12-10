import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ToolImage } from '../shared/api.ts'
import type { ToolImageData } from './agents/types.ts'

export const IMAGE_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

const HASH_PATTERN = /^[0-9a-f]{64}$/

export function isMediaHash(value: string) {
  return HASH_PATTERN.test(value)
}

export class MediaStore {
  readonly dir: string

  constructor(dir: string) {
    this.dir = dir
  }

  #file(hash: string, extension: string) {
    return join(this.dir, `${hash}.${extension}`)
  }

  save(image: ToolImageData): ToolImage | null {
    const extension = IMAGE_TYPES[image.mimeType.toLowerCase()]
    if (!extension) return null
    const bytes = Buffer.from(image.data, 'base64')
    if (!bytes.length) return null
    const hash = createHash('sha256').update(bytes).digest('hex')
    const file = this.#file(hash, extension)
    if (!existsSync(file)) {
      mkdirSync(this.dir, { recursive: true, mode: 0o700 })
      const partial = `${file}.${process.pid}.part`
      writeFileSync(partial, bytes, { mode: 0o600 })
      renameSync(partial, file)
    }
    return { hash, mimeType: image.mimeType.toLowerCase(), caption: image.caption }
  }

  path(image: Pick<ToolImage, 'hash' | 'mimeType'>) {
    const extension = IMAGE_TYPES[image.mimeType.toLowerCase()]
    if (!extension || !isMediaHash(image.hash)) return null
    const file = this.#file(image.hash, extension)
    return existsSync(file) ? file : null
  }

  read(hash: string) {
    if (!isMediaHash(hash)) return undefined
    for (const [mimeType, extension] of Object.entries(IMAGE_TYPES)) {
      const file = this.#file(hash, extension)
      if (existsSync(file)) return { mimeType, bytes: readFileSync(file) }
    }
    return undefined
  }
}
