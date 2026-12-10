import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { STYLE_LOOK } from '@dfs/contracts'
import { type Database, OLD_DB_FILE, transaction } from './db.ts'
import { coverTypeOf } from './files.ts'
import { importLegacy, LEGACY_LIBRARY_DIR } from './legacy.ts'
import type { Library, NewExample, NewStyle } from './library.ts'

export const MIGRATED_KEY = 'migrated'
export const OLD_COVERS_DIR = 'covers'
export const OLD_SHOT_CAPTION = '\u6210\u7247\u91cc\u622a\u7684\u753b\u9762'
export const OLD_SHOT_SECTION = 'design'

interface OldRow {
  id: string
  name: string
  prompt: string
  brand?: number
  cover?: string | null
  shots?: string
  version: number
  created_at: number
  updated_at: number
  deleted_at: number | null
}

function shotNames(row: OldRow) {
  try {
    const parsed: unknown = JSON.parse(row.shots ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((name): name is string => typeof name === 'string') : []
  } catch {
    return []
  }
}

function openOld(file: string) {
  try {
    return new DatabaseSync(file, { readOnly: true })
  } catch {
    return new DatabaseSync(file)
  }
}

function readOldRows(file: string) {
  const old = openOld(file)
  try {
    const tables = old.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'prompts'").all()
    if (!tables.length) return []
    return old.prepare('SELECT * FROM prompts ORDER BY created_at, rowid').all() as unknown as OldRow[]
  } finally {
    old.close()
  }
}

function readOldImage(coversDir: string, name: string | null | undefined) {
  if (!name || name.includes('/') || name.includes('\\')) return null
  try {
    const bytes = readFileSync(path.join(coversDir, name))
    const type = coverTypeOf(bytes)
    return type ? { bytes, type } : null
  } catch {
    return null
  }
}

function fromOld(library: Library, dataDir: string): NewStyle[] {
  const coversDir = path.join(dataDir, OLD_COVERS_DIR)
  return readOldRows(path.join(dataDir, OLD_DB_FILE)).map((row) => {
    const cover = readOldImage(coversDir, row.cover)
    const examples: NewExample[] = []
    for (const [index, shot] of shotNames(row).entries()) {
      const image = readOldImage(coversDir, shot)
      if (!image) continue
      const stored = library.blobs.putBytes(image.bytes)
      const extension = image.type === 'image/png' ? 'png' : image.type === 'image/webp' ? 'webp' : 'jpg'
      examples.push({
        kind: 'image',
        source: 'added',
        name: `\u53c2\u8003\u622a\u56fe ${index + 1}.${extension}`,
        blob: stored.hash,
        size: stored.size,
        caption: OLD_SHOT_CAPTION,
        section: OLD_SHOT_SECTION,
      })
    }
    return {
      id: row.id,
      name: row.name,
      brand: row.brand === 1,
      sections: { [STYLE_LOOK]: row.prompt ?? '' },
      cover: cover ? { hash: library.blobs.putBytes(cover.bytes).hash, type: cover.type } : null,
      materials: [],
      examples,
      version: row.version,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      deletedAt: row.deleted_at,
    }
  })
}

function fromLegacy(dataDir: string, now: () => number): NewStyle[] {
  return importLegacy(path.join(dataDir, LEGACY_LIBRARY_DIR)).map((item, index) => ({
    name: item.name,
    brand: false,
    sections: { [STYLE_LOOK]: item.look },
    cover: null,
    materials: [],
    examples: [],
    createdAt: now() + index,
  }))
}

export function migrate(db: Database, library: Library, dataDir: string, now: () => number = Date.now) {
  const done = () => db.prepare('SELECT value FROM meta WHERE key = ?').get(MIGRATED_KEY)
  if (done()) return null
  const source = existsSync(path.join(dataDir, OLD_DB_FILE)) ? 'prompts' : 'legacy'
  const styles = source === 'prompts' ? fromOld(library, dataDir) : fromLegacy(dataDir, now)
  const added = transaction(db, () => {
    if (done()) return 0
    let count = 0
    for (const style of styles) {
      if (style.id && library.has(style.id)) continue
      library.insert(style, { by: 'owner', action: 'start' })
      count += 1
    }
    db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run(MIGRATED_KEY, `${source} ${now()}`)
    return count
  })
  if (added) library.changed()
  return { source, added }
}
