import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { z } from 'zod'

export class AssetNotes<T> {
  readonly #dir: string
  readonly #schema: z.ZodType<T>

  constructor(dir: string, schema: z.ZodType<T>) {
    this.#dir = dir
    this.#schema = schema
  }

  async save(assetId: string, note: T) {
    await mkdir(this.#dir, { recursive: true })
    await writeFile(path.join(this.#dir, `${assetId}.json`), JSON.stringify(note))
  }

  async read(assetId: string): Promise<T | null> {
    try {
      const raw = await readFile(path.join(this.#dir, `${path.basename(assetId)}.json`), 'utf8')
      return this.#schema.parse(JSON.parse(raw))
    } catch {
      return null
    }
  }
}
