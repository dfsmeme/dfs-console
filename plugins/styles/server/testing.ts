import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { crc32, deflateRawSync } from 'node:zlib'
import { Blobs } from './blobs.ts'
import { openDatabase } from './db.ts'
import { Drafts } from './drafts.ts'
import { EMPTY_RECORD } from './history.ts'
import { Library, type NewMaterial } from './library.ts'
import { followMaterials } from './material-examples.ts'
import { Shelf, type ShelfOptions } from './shelf.ts'

export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)
export const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46])

export function tempDir(prefix = 'styles-test-') {
  const dir = mkdtempSync(path.join(process.env.TMPDIR || tmpdir(), prefix))
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
}

const NO_USES: ShelfOptions['uses'] = { of: async () => ({ used: {}, unanswered: [], projectNamesKnown: true }) }

export function testLibrary(dataDir?: string, options: Partial<Pick<ShelfOptions, 'effects' | 'uses'>> = {}) {
  const temp = tempDir()
  const dir = dataDir ?? temp.dir
  const db = openDatabase(':memory:')
  let now = 1_800_000_000_000
  const blobs = new Blobs(dir)
  const library = new Library({ db, blobs, now: () => now++ })
  const drafts = new Drafts({ db, library, media: { coverFrom: async () => null }, now: () => now++ })
  const shelf = new Shelf({ db, library, drafts, effects: null, uses: NO_USES, ...options })
  return {
    ...temp,
    dir,
    db,
    blobs,
    library,
    drafts,
    shelf,
    now: () => now++,
    cleanup: () => {
      db.close()
      temp.cleanup()
    },
  }
}

export const CURATED_USAGE = { overview: '先读 00_索引.md。', look: '深底。' }

export async function finishDraft(drafts: Drafts, id: string, sections: Record<string, string> = CURATED_USAGE) {
  const updated = await drafts.update(id, { sections })
  if (!updated.ok) throw new Error(updated.error)
  const finished = drafts.finish(id)
  if (!finished.ok) throw new Error(finished.error)
  return finished.style
}

export function recurate(library: Library, id: string, files: readonly NewMaterial[]) {
  const records = files.map((file) => ({ path: file.path, blob: file.hash, size: file.size, kind: file.kind }))
  return library.applyCuration(id, {
    materials: records,
    originals: records,
    curation: EMPTY_RECORD,
    head: (current) => ({ ...current, examples: followMaterials(current.examples, records) }),
  })
}

export function writeLegacyStyle(libraryDir: string, id: string, files: Record<string, string>) {
  const dir = path.join(libraryDir, 'styles', id)
  mkdirSync(dir, { recursive: true })
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text)
}

export interface ZipEntryInput {
  name: string | Buffer
  data?: Buffer | string
  utf8?: boolean
  mode?: number
  method?: 0 | 8
  crc?: number
}

export function makeZip(entries: readonly ZipEntryInput[]) {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const entry of entries) {
    const name = typeof entry.name === 'string' ? Buffer.from(entry.name, 'utf8') : entry.name
    const data = typeof entry.data === 'string' ? Buffer.from(entry.data, 'utf8') : (entry.data ?? Buffer.alloc(0))
    const method = entry.method ?? 8
    const body = method === 8 ? deflateRawSync(data) : data
    const crc = entry.crc ?? crc32(data)
    const flags = entry.utf8 ? 0x800 : 0
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(flags, 6)
    local.writeUInt16LE(method, 8)
    local.writeUInt32LE(crc >>> 0, 14)
    local.writeUInt32LE(body.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(name.length, 26)
    locals.push(local, name, body)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(entry.mode === undefined ? 20 : (3 << 8) | 20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(flags, 8)
    central.writeUInt16LE(method, 10)
    central.writeUInt32LE(crc >>> 0, 16)
    central.writeUInt32LE(body.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(((entry.mode ?? 0) << 16) >>> 0, 38)
    central.writeUInt32LE(offset, 42)
    centrals.push(central, name)
    offset += local.length + name.length + body.length
  }
  const directory = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, directory, end])
}
