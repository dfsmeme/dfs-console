import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { FrameBlock } from '../shared/api.ts'

const KEY = /^[0-9a-f]{1,64}$/

export class FrameBlocks {
  readonly #dir: string | null
  readonly #known = new Map<string, FrameBlock[]>()

  constructor(cacheDir: string | null) {
    this.#dir = cacheDir === null ? null : path.join(cacheDir, 'frames')
  }

  get(key: string): FrameBlock[] | null {
    const known = this.#known.get(key)
    if (known) return known
    if (!this.#dir || !KEY.test(key)) return null
    const file = this.#file(key)
    if (!existsSync(file)) return null
    try {
      const blocks = JSON.parse(readFileSync(file, 'utf8')) as FrameBlock[]
      this.#known.set(key, blocks)
      return blocks
    } catch {
      return null
    }
  }

  has(key: string) {
    return this.get(key) !== null
  }

  save(key: string, blocks: FrameBlock[]) {
    this.#known.set(key, blocks)
    if (!this.#dir || !KEY.test(key)) return
    mkdirSync(this.#dir, { recursive: true })
    const file = this.#file(key)
    const part = `${file}.${process.pid}.part`
    writeFileSync(part, JSON.stringify(blocks))
    renameSync(part, file)
  }

  #file(key: string) {
    return path.join(this.#dir as string, `${key}.blocks.json`)
  }
}
