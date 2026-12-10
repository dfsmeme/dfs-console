import { randomBytes } from 'node:crypto'
import { renameSync } from 'node:fs'
import { copyOf, STYLE_COVER_BYTES_LIMIT } from '@dfs/contracts'
import {
  CURATION_ENTRY_PATTERN,
  type CurationRecord,
  EXAMPLE_BYTES_LIMIT,
  type ImportChoice,
  type ImportResult,
  type PackageResult,
  type Skipped,
  type StyleResult,
} from '../shared/api.ts'
import { readHead } from './blobs.ts'
import { importerCopy } from './copy/importer.ts'
import { newEntryId } from './curation.ts'
import { DRAFT_EXISTS, type Drafts } from './drafts.ts'
import { coverTypeOf, decodeText, exampleKindOf } from './files.ts'
import { folderName, readFolder } from './folder.ts'
import { EMPTY_RECORD } from './history.ts'
import {
  EXAMPLE_ID_PATTERN,
  type Library,
  type NewExample,
  type NewMaterial,
  type NewStyle,
  nameProblem,
  sectionsProblem,
} from './library.ts'
import { materialExamples } from './material-examples.ts'
import type { Media } from './media.ts'
import {
  CURATION_FILE,
  MANIFEST_BYTES_LIMIT,
  MANIFEST_FILE,
  MATERIALS_DIR,
  type Manifest,
  ORIGINALS_DIR,
  PROPOSALS_FILE,
  parseUsage,
  readManifest,
  USAGE_BYTES_LIMIT,
} from './package-format.ts'
import { type PackageFile, type PackageRead, readPackage, readPackageFile } from './zip.ts'

export const EMPTY_PACKAGE = (): string => copyOf(importerCopy).noFilesInZip
export const EMPTY_FOLDER = (): string => copyOf(importerCopy).noFilesInFolder
export const IMPORT_EXPIRED = (): string => copyOf(importerCopy).expired
export const NOT_IN_PACKAGE = (): string => copyOf(importerCopy).notPackageFile
export const MISSING_IN_PACKAGE = (): string => copyOf(importerCopy).noSuchFile
export const PENDING_MS = 30 * 60_000

type Source = { kind: 'zip'; file: string; name: string } | { kind: 'folder'; dir: string }

interface Held {
  source: Source
  name: string
  timer: NodeJS.Timeout
}

type Content = { ok: true; style: NewStyle; skipped: Skipped[] } | { ok: false; error: string }

function stripPrefix(files: readonly PackageFile[], prefix: string): NewMaterial[] {
  return files
    .filter((file) => file.path.startsWith(prefix))
    .map((file) => ({ ...file, path: file.path.slice(prefix.length) }))
}

function sourceLabel(source: Source) {
  return source.kind === 'zip' ? source.name : source.dir
}

function emptyError(source: Source, skipped: readonly Skipped[]) {
  const reasons = skipped.length ? copyOf(importerCopy).skipped(skipped.length) : ''
  return `${source.kind === 'zip' ? EMPTY_PACKAGE() : EMPTY_FOLDER()}${reasons}`
}

function importedRecord(record: Manifest['curation']): CurationRecord {
  if (!record) return EMPTY_RECORD
  const ids = new Set<string>()
  return {
    entries: record.entries.map((entry) => {
      const id = CURATION_ENTRY_PATTERN.test(entry.id) && !ids.has(entry.id) ? entry.id : newEntryId()
      ids.add(id)
      return { ...entry, id }
    }),
    dropped: record.dropped,
    base: null,
    restored: record.restored ?? [],
  }
}

export class Importer {
  readonly #library: Library
  readonly #drafts: Drafts
  readonly #media: Pick<Media, 'coverFrom'>
  readonly #held = new Map<string, Held>()
  #queue: Promise<unknown> = Promise.resolve()

  constructor(library: Library, drafts: Drafts, media: Pick<Media, 'coverFrom'>) {
    this.#library = library
    this.#drafts = drafts
    this.#media = media
  }

  #run<T>(task: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(task)
    this.#queue = run.catch(() => {})
    return run
  }

  import(zipFile: string, name: string, fileName = 'package.zip'): Promise<ImportResult> {
    return this.#run(() => this.#import({ kind: 'zip', file: zipFile, name: fileName }, name))
  }

  importFolder(dir: string, name: string): Promise<ImportResult> {
    return this.#run(() => this.#import({ kind: 'folder', dir }, name || folderName(dir)))
  }

  resolve(token: string, choice: ImportChoice, version: number | null): Promise<ImportResult> {
    return this.#run(() => this.#resolve(token, choice, version))
  }

  replace(id: string, zipFile: string, fileName = 'package.zip'): Promise<PackageResult> {
    return this.#run(() => this.#replace(id, { kind: 'zip', file: zipFile, name: fileName }))
  }

  replaceFolder(id: string, dir: string): Promise<PackageResult> {
    return this.#run(() => this.#replace(id, { kind: 'folder', dir }))
  }

  cancel(token: string) {
    const held = this.#held.get(token)
    if (!held) return false
    this.#drop(token, held)
    return true
  }

  #drop(token: string, held: Held) {
    clearTimeout(held.timer)
    this.#held.delete(token)
    if (held.source.kind === 'zip') this.#library.blobs.discard(held.source.file)
  }

  #hold(source: Source, name: string) {
    const token = randomBytes(12).toString('hex')
    let kept = source
    if (source.kind === 'zip') {
      const file = this.#library.blobs.tempFile('.zip')
      renameSync(source.file, file)
      kept = { ...source, file }
    }
    const timer = setTimeout(() => {
      const held = this.#held.get(token)
      if (held) this.#drop(token, held)
    }, PENDING_MS)
    timer.unref()
    this.#held.set(token, { source: kept, name, timer })
    return token
  }

  #read(source: Source): Promise<PackageRead> {
    return source.kind === 'zip'
      ? readPackage(source.file, this.#library.blobs)
      : readFolder(source.dir, this.#library.blobs)
  }

  async #cover(files: readonly PackageFile[]): Promise<NewStyle['cover']> {
    const blobs = this.#library.blobs
    for (const file of files) {
      if (file.kind !== 'image') continue
      const type = coverTypeOf(readHead(blobs.file(file.hash), 16))
      if (type && file.size <= STYLE_COVER_BYTES_LIMIT) return { hash: file.hash, type }
      const bytes = await this.#media.coverFrom(file.hash, 'image')
      if (bytes) return { hash: blobs.putBytes(bytes).hash, type: 'image/jpeg' }
    }
    for (const file of files) {
      if (file.kind !== 'video') continue
      const bytes = await this.#media.coverFrom(file.hash, 'video')
      if (bytes) return { hash: blobs.putBytes(bytes).hash, type: 'image/jpeg' }
    }
    return null
  }

  #manifestOf(files: readonly PackageFile[]) {
    const file = files.find((item) => item.path === MANIFEST_FILE)
    if (!file || file.size > MANIFEST_BYTES_LIMIT) return null
    return readManifest(this.#library.blobs.read(file.hash))
  }

  #originalsOf(files: readonly PackageFile[], manifest: Manifest, skipped: Skipped[]): NewMaterial[] {
    const materials = stripPrefix(files, MATERIALS_DIR)
    if (!manifest.originals) return materials
    const byPath = new Map(files.map((file) => [file.path, file]))
    const seen = new Set<string>()
    const originals: NewMaterial[] = []
    for (const item of manifest.originals) {
      const file = byPath.get(item.file)
      const inPackage = item.file.startsWith(ORIGINALS_DIR) || item.file.startsWith(MATERIALS_DIR)
      if (!file || !inPackage || seen.has(item.path)) {
        skipped.push({ path: item.file, reason: MISSING_IN_PACKAGE() })
        continue
      }
      seen.add(item.path)
      originals.push({ ...file, path: item.path })
    }
    return originals
  }

  #fromExport(files: readonly PackageFile[], manifest: Manifest, name: string): Content {
    const blobs = this.#library.blobs
    const byPath = new Map(files.map((file) => [file.path, file]))
    const usageFile = byPath.get(manifest.usage)
    const usageBytes = usageFile && usageFile.size <= USAGE_BYTES_LIMIT ? blobs.read(usageFile.hash) : null
    const sections = usageBytes ? parseUsage(decodeText(usageBytes).text) : {}
    const problem = sectionsProblem(sections)
    if (problem) return { ok: false, error: problem }
    const skipped: Skipped[] = []
    const used = new Set([MANIFEST_FILE, manifest.usage, PROPOSALS_FILE, CURATION_FILE])
    const materials = stripPrefix(files, MATERIALS_DIR)
    const originals = this.#originalsOf(files, manifest, skipped)
    let cover: NewStyle['cover'] = null
    if (manifest.cover) {
      used.add(manifest.cover)
      const file = byPath.get(manifest.cover)
      const type = file ? coverTypeOf(readHead(blobs.file(file.hash), 16)) : null
      if (file && type && file.size <= STYLE_COVER_BYTES_LIMIT) cover = { hash: file.hash, type }
      else skipped.push({ path: manifest.cover, reason: file ? copyOf(importerCopy).coverKind : MISSING_IN_PACKAGE() })
    }
    const ids = new Set<string>()
    const examples: NewExample[] = []
    const listed = new Set<string>()
    for (const item of manifest.examples) {
      used.add(item.file)
      const file = byPath.get(item.file)
      const kind = file ? exampleKindOf(file.kind) : null
      if (!file || !kind) {
        skipped.push({ path: item.file, reason: file ? copyOf(importerCopy).exampleKind : MISSING_IN_PACKAGE() })
        continue
      }
      const fromMaterials = item.file.startsWith(MATERIALS_DIR)
      if (!fromMaterials && file.size > EXAMPLE_BYTES_LIMIT) {
        skipped.push({ path: item.file, reason: copyOf(importerCopy).exampleTooLarge(EXAMPLE_BYTES_LIMIT / 1_000_000) })
        continue
      }
      const path = fromMaterials ? item.file.slice(MATERIALS_DIR.length) : item.name
      if (fromMaterials) listed.add(path)
      const id = EXAMPLE_ID_PATTERN.test(item.id) && !ids.has(item.id) ? item.id : undefined
      if (id) ids.add(id)
      examples.push({
        ...(id ? { id } : {}),
        kind,
        source: fromMaterials ? 'materials' : 'added',
        name: path,
        blob: file.hash,
        size: file.size,
        caption: item.caption,
        section: item.section,
        counter: item.counter === true,
      })
    }
    examples.push(...materialExamples(materials.filter((file) => !listed.has(file.path))))
    for (const file of files)
      if (!file.path.startsWith(MATERIALS_DIR) && !file.path.startsWith(ORIGINALS_DIR) && !used.has(file.path))
        skipped.push({ path: file.path, reason: NOT_IN_PACKAGE() })
    return {
      ok: true,
      style: {
        id: manifest.id,
        name,
        brand: manifest.brand,
        sections,
        cover,
        materials,
        examples,
        proposals: manifest.proposals ?? [],
        originals,
        curation: importedRecord(manifest.curation),
      },
      skipped,
    }
  }

  async #peek(source: Source) {
    if (source.kind === 'zip')
      return readManifest(await readPackageFile(source.file, MANIFEST_FILE, MANIFEST_BYTES_LIMIT))
    return null
  }

  async #import(source: Source, name: string): Promise<ImportResult> {
    const problem = nameProblem(name)
    if (problem) return { ok: false, error: problem }
    const peeked = await this.#peek(source)
    if (peeked && !peeked.ok) return peeked
    const existing = peeked ? this.#library.detail(peeked.manifest.id) : null
    if (existing) return { ok: true, token: this.#hold(source, name), existing }
    const read = await this.#read(source)
    if (!read.ok) return read
    const written = read.files.map((file) => file.hash)
    if (!read.files.length) return { ok: false, error: emptyError(source, read.skipped) }
    let cover: NewStyle['cover'] = null
    try {
      const manifest = this.#manifestOf(read.files)
      if (manifest && !manifest.ok) return manifest
      if (manifest?.ok) {
        const known = this.#library.detail(manifest.manifest.id)
        if (known) {
          this.#library.sweep(written)
          return { ok: true, token: this.#hold(source, name), existing: known }
        }
        const content = this.#fromExport(read.files, manifest.manifest, name)
        if (!content.ok) return content
        const result = this.#library.add(content.style, { by: 'owner', action: 'import' })
        if (!result.ok) throw new Error(result.error)
        return { ok: true, style: result.style, skipped: [...read.skipped, ...content.skipped] }
      }
      cover = await this.#cover(read.files)
      const draft = this.#drafts.startImport({ name, source: sourceLabel(source), originals: read.files, cover })
      return { ok: true, draft, skipped: read.skipped }
    } catch (error) {
      return { ok: false, error: (error as Error).message }
    } finally {
      this.#library.sweep([...written, ...(cover ? [cover.hash] : [])])
    }
  }

  async #resolve(token: string, choice: ImportChoice, version: number | null): Promise<ImportResult> {
    const held = this.#held.get(token)
    if (!held) return { ok: false, error: IMPORT_EXPIRED() }
    clearTimeout(held.timer)
    this.#held.delete(token)
    let written: string[] = []
    try {
      const read = await this.#read(held.source)
      if (!read.ok) return read
      written = read.files.map((file) => file.hash)
      const manifest = this.#manifestOf(read.files)
      if (!manifest?.ok) return { ok: false, error: manifest?.error ?? copyOf(importerCopy).noManifest(MANIFEST_FILE) }
      const content = this.#fromExport(read.files, manifest.manifest, held.name)
      if (!content.ok) return content
      const skipped = [...read.skipped, ...content.skipped]
      let result: StyleResult
      if (choice === 'new') {
        const { id: _id, ...rest } = content.style
        result = this.#library.add({ ...rest, brand: false }, { by: 'owner', action: 'import' })
      } else {
        if (version === null) return { ok: false, error: copyOf(importerCopy).needVersion }
        if (this.#drafts.has(manifest.manifest.id)) return { ok: false, error: DRAFT_EXISTS() }
        result = this.#library.replaceAll(manifest.manifest.id, content.style, version)
      }
      return result.ok ? { ok: true, style: result.style, skipped } : { ok: false, error: result.error }
    } catch (error) {
      return { ok: false, error: (error as Error).message }
    } finally {
      if (held.source.kind === 'zip') this.#library.blobs.discard(held.source.file)
      this.#library.sweep(written)
    }
  }

  async #replace(id: string, source: Source): Promise<PackageResult> {
    const style = this.#library.detail(id)
    if (!style) return { ok: false, reason: 'missing', error: copyOf(importerCopy).noStyle(id) }
    if (style.deleted) return { ok: false, reason: 'deleted', error: copyOf(importerCopy).deleted(style.name) }
    if (this.#drafts.has(id)) return { ok: false, reason: 'invalid', error: DRAFT_EXISTS() }
    const read = await this.#read(source)
    if (!read.ok) return { ok: false, reason: 'invalid', error: read.error }
    const written = read.files.map((file) => file.hash)
    try {
      const manifest = this.#manifestOf(read.files)
      if (manifest && !manifest.ok) return { ok: false, reason: 'invalid', error: manifest.error }
      const skipped = [...read.skipped]
      const files: NewMaterial[] = manifest ? this.#originalsOf(read.files, manifest.manifest, skipped) : read.files
      if (!files.length) return { ok: false, reason: 'invalid', error: emptyError(source, read.skipped) }
      const draft = this.#drafts.startPackage(id, sourceLabel(source), files)
      if (typeof draft === 'string') return { ok: false, reason: 'invalid', error: draft }
      return { ok: true, draft, skipped }
    } finally {
      this.#library.sweep(written)
    }
  }
}
