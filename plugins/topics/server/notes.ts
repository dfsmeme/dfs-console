import { realpathSync } from 'node:fs'
import { open, readdir, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import { copyOf } from '@dfs/contracts'
import type { NoteFolder } from '../shared/api.ts'
import { notesCopy } from './copy/notes.ts'
import type { Database } from './db.ts'

export const NOTES_SCANNED = 20_000
export const NOTE_BYTES = 512 * 1024
export const NOTE_PAGE = 8000
export const HITS_LIMIT = 12
export const FOLDERS_LIMIT = 10
const DEPTH = 12

export class NotesError extends Error {}

export interface NoteHit {
  note: string
  title: string
  excerpt: string
}

function inside(root: string, file: string) {
  const relative = path.relative(root, file)
  return relative !== '' && !relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative)
}

function hidden(relative: string) {
  return relative.split(/[\\/]/).some((part) => part.startsWith('.'))
}

export class Notes {
  readonly #db: Database
  readonly #now: () => number

  constructor(db: Database, now: () => number = Date.now) {
    this.#db = db
    this.#now = now
  }

  #roots() {
    return this.#db.prepare('SELECT dir, name FROM note_folders ORDER BY added_at').all() as unknown as {
      dir: string
      name: string
    }[]
  }

  get allowed() {
    return this.#roots().length > 0
  }

  async folders(): Promise<NoteFolder[]> {
    return Promise.all(
      this.#roots().map(async ({ dir, name }) => ({
        dir,
        name,
        notes: await stat(dir).then(
          async () => (await this.#files(dir)).length,
          () => null,
        ),
      })),
    )
  }

  async add(dir: string) {
    const copy = copyOf(notesCopy)
    if (!path.isAbsolute(dir)) throw new NotesError(copy.notFolder)
    const real = await realpath(dir).catch(() => null)
    if (!real || !(await stat(real)).isDirectory()) throw new NotesError(copy.notFolder)
    if (path.dirname(real) === real) throw new NotesError(copy.tooWide)
    const roots = this.#roots()
    if (roots.length >= FOLDERS_LIMIT) throw new NotesError(copy.tooMany(FOLDERS_LIMIT))
    if (roots.some((root) => root.dir === real)) return
    const taken = new Set(roots.map((root) => root.name))
    const base = path.basename(real).replaceAll('/', ' ')
    let name = base
    for (let count = 2; taken.has(name); count += 1) name = `${base} ${count}`
    this.#db.prepare('INSERT INTO note_folders (dir, name, added_at) VALUES (?, ?, ?)').run(real, name, this.#now())
  }

  remove(dir: string) {
    return this.#db.prepare('DELETE FROM note_folders WHERE dir = ?').run(dir).changes > 0
  }

  async #files(root: string) {
    const found: string[] = []
    let scanned = 0
    const walk = async (dir: string, depth: number): Promise<void> => {
      const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
      for (const entry of entries) {
        scanned += 1
        if (scanned > NOTES_SCANNED) return
        if (entry.name.startsWith('.')) continue
        const file = path.join(dir, entry.name)
        if (entry.isDirectory() && depth < DEPTH) await walk(file, depth + 1)
        else if (entry.isFile() && /\.md$/i.test(entry.name)) found.push(file)
      }
    }
    await walk(root, 0)
    return found
  }

  async #read(root: string, file: string) {
    const real = await realpath(file).catch(() => null)
    if (!real || !inside(realpathSync(root), real)) return null
    const handle = await open(real, 'r').catch(() => null)
    if (!handle) return null
    try {
      if (!(await handle.stat()).isFile()) return null
      const buffer = Buffer.alloc(NOTE_BYTES)
      const { bytesRead } = await handle.read(buffer, 0, NOTE_BYTES, 0)
      return buffer.subarray(0, bytesRead).toString('utf8')
    } finally {
      await handle.close()
    }
  }

  async search(query: string): Promise<NoteHit[]> {
    const copy = copyOf(notesCopy)
    const roots = this.#roots()
    if (!roots.length) throw new NotesError(copy.notAllowed)
    const words = [...new Set(query.toLowerCase().split(/\s+/).filter(Boolean))].slice(0, 10)
    if (!words.length) throw new NotesError(copy.needQuery)
    const hits: (NoteHit & { score: number })[] = []
    for (const root of roots) {
      for (const file of await this.#files(root.dir)) {
        const text = await this.#read(root.dir, file)
        if (text === null) continue
        const lower = text.toLowerCase()
        const title = path.basename(file).replace(/\.md$/i, '')
        const titled = title.toLowerCase()
        const matched = words.filter((word) => lower.includes(word) || titled.includes(word))
        if (!matched.length) continue
        const at = Math.min(...matched.map((word) => lower.indexOf(word)).filter((index) => index >= 0), text.length)
        const from = at === text.length ? 0 : Math.max(0, at - 80)
        hits.push({
          note: `${root.name}/${path.relative(root.dir, file).split(path.sep).join('/')}`,
          title,
          excerpt: text
            .slice(from, from + 280)
            .replace(/\s+/g, ' ')
            .trim(),
          score: matched.length * 10 + matched.filter((word) => titled.includes(word)).length * 5,
        })
      }
    }
    return hits
      .sort((a, b) => b.score - a.score || a.note.localeCompare(b.note))
      .slice(0, HITS_LIMIT)
      .map(({ score: _score, ...hit }) => hit)
  }

  async read(note: string, page: number) {
    const copy = copyOf(notesCopy)
    const roots = this.#roots()
    if (!roots.length) throw new NotesError(copy.notAllowed)
    const root = roots.find(({ name }) => note.startsWith(`${name}/`))
    const relative = root ? note.slice(root.name.length + 1) : ''
    if (!root || !relative || hidden(relative) || !/\.md$/i.test(relative)) throw new NotesError(copy.missing(note))
    const text = await this.#read(root.dir, path.join(root.dir, relative))
    if (text === null) throw new NotesError(copy.missing(note))
    const pages = Math.max(1, Math.ceil(text.length / NOTE_PAGE))
    const shown = Math.min(pages, Math.max(1, page))
    return { text: text.slice((shown - 1) * NOTE_PAGE, shown * NOTE_PAGE), page: shown, pages }
  }
}
