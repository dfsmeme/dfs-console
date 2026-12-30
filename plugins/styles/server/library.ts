import {
  copyOf,
  defaultStyleTier,
  newStyleId,
  STYLE_COVER_BYTES_LIMIT,
  STYLE_LOOK,
  STYLE_NAME_LIMIT,
  STYLE_SECTION_LIMIT,
  type StyleBrief,
  StyleCreate,
  type StyleTier,
} from '@dfs/contracts'
import { transaction } from '@dfs/plugin-server/database'
import {
  type Author,
  CAPTION_LIMIT,
  type CurationMention,
  type CurationRecord,
  type ExampleEdit,
  type ExampleKind,
  type ExampleSource,
  type FileKind,
  MATERIAL_EXAMPLE_KEPT,
  type MaterialChanges,
  type MaterialFile,
  type ProposalResult,
  type ProposalStatus,
  SECTION_ID_PATTERN,
  type StyleDetail,
  type StyleExample,
  type StyleProposal,
  type StyleResult,
  type VersionAction,
  type VersionChanges,
  type VersionDetail,
  type VersionEntry,
} from '../shared/api.ts'
import { appliedText, isExampleKind, withConflictNote } from '../shared/proposals.ts'
import type { Blobs } from './blobs.ts'
import { libraryCopy } from './copy/library.ts'
import { entryLabel, withRestored } from './curation.ts'
import type { Database } from './db.ts'
import { draftBriefOf } from './drafts.ts'
import { contentTypeOf, coverTypeOf } from './files.ts'
import {
  changesBetween,
  compareFiles,
  recordOf as curationOf,
  EMPTY_RECORD,
  type ExampleRecord,
  exampleOf,
  fileOf,
  History,
  isEmptyChange,
  type MaterialRecord,
  recordText,
  type Snapshot,
  sameFiles,
} from './history.ts'
import { followMaterials, type NewExample, newExampleId } from './material-examples.ts'
import {
  type AdoptedRecord,
  type NewProposal,
  newBatchId,
  type ProposalOrigin,
  ProposalStore,
  proposalOf,
} from './proposals.ts'
import { shownCoverKind } from './shown-cover.ts'
import { mentions, UsageRefs } from './usage-refs.ts'

export { followMaterials, type NewExample } from './material-examples.ts'

export const BRAND_NOT_BOOLEAN = (): string => copyOf(libraryCopy).badBrand
export const COVER_TOO_BIG = (): string => copyOf(libraryCopy).coverTooLarge(STYLE_COVER_BYTES_LIMIT / 1_000_000)
export const COVER_NOT_IMAGE = (): string => copyOf(libraryCopy).coverKind
export const PROPOSAL_STALE = (): string => copyOf(libraryCopy).staleFind
export const PROPOSAL_EMPTY = (): string => copyOf(libraryCopy).emptyText
const COPY_SUFFIX = (): string => copyOf(libraryCopy).copySuffix

interface StyleRow {
  id: string
  name: string
  brand: number
  cover: string | null
  cover_type: string | null
  version: number
  created_at: number
  updated_at: number
  deleted_at: number | null
  originals: number | null
  curation: string | null
}

interface ExampleRow extends ExampleRecord {
  style_id: string
}

interface MaterialRow extends MaterialRecord {
  style_id: string
}

export interface NewMaterial {
  path: string
  hash: string
  size: number
  kind: FileKind
}

export interface NewStyle {
  id?: string
  name: string
  brand: boolean
  sections: Record<string, string>
  cover: { hash: string; type: string } | null
  materials: readonly NewMaterial[]
  examples: readonly NewExample[]
  version?: number
  createdAt?: number
  updatedAt?: number
  deletedAt?: number | null
  proposals?: readonly AdoptedRecord[]
  originals?: readonly NewMaterial[] | null
  curation?: CurationRecord
}

export interface StyleChange {
  name?: string
  brand?: boolean
  sections?: Record<string, string>
  examples?: readonly ExampleEdit[]
}

export interface StoredFile {
  hash: string
  size: number
  type: string
}

export interface Origin {
  by: Author
  action: VersionAction
  source?: number | null
  proposal?: string | null
}

export type ProposeResult =
  | { ok: true; batch: string; proposals: StyleProposal[]; refused: { index: number; reason: string }[] }
  | { ok: false; error: string }

const OWNER_EDIT: Origin = { by: 'owner', action: 'edit' }

function invalid(error: string): StyleResult {
  return { ok: false, reason: 'invalid', error }
}

export function nameProblem(name: string, kept?: string) {
  if (name.trim() === kept?.trim()) return null
  if (!name.trim()) return copyOf(libraryCopy).emptyName
  if (name.trim().length > STYLE_NAME_LIMIT) return copyOf(libraryCopy).nameTooLong(STYLE_NAME_LIMIT)
  return null
}

export function sectionsProblem(sections: Record<string, unknown>, kept: Record<string, string> = {}) {
  for (const [section, text] of Object.entries(sections)) {
    if (!SECTION_ID_PATTERN.test(section)) return copyOf(libraryCopy).badSection(section)
    if (typeof text !== 'string') return copyOf(libraryCopy).sectionText(section)
    if (text.trim().length > STYLE_SECTION_LIMIT && text.trim() !== kept[section]?.trim())
      return copyOf(libraryCopy).sectionTooLong(STYLE_SECTION_LIMIT, section)
  }
  return null
}

export function examplesProblem(examples: readonly unknown[]) {
  for (const raw of examples) {
    const edit = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
    if (typeof edit.id !== 'string') return copyOf(libraryCopy).needExampleId
    if (edit.caption !== undefined && typeof edit.caption !== 'string') return copyOf(libraryCopy).captionText(edit.id)
    if (typeof edit.caption === 'string' && edit.caption.trim().length > CAPTION_LIMIT)
      return copyOf(libraryCopy).captionTooLong(CAPTION_LIMIT)
    const section = edit.section
    if (section !== undefined && section !== null && (typeof section !== 'string' || !SECTION_ID_PATTERN.test(section)))
      return copyOf(libraryCopy).exampleSection(edit.id)
  }
  return null
}

export const EXAMPLE_ID_PATTERN = /^ex_[0-9a-f]{8}$/

function recordOf(file: NewMaterial): MaterialRecord {
  return { path: file.path, blob: file.hash, size: file.size, kind: file.kind }
}

export interface LibraryOptions {
  db: Database
  blobs: Blobs
  now?: () => number
}

interface Written {
  released?: string[]
  materials?: number
  changes?: VersionChanges
}

export interface CuratedHead {
  name: string
  cover: string | null
  coverType: string | null
  sections: Record<string, string>
  examples: ExampleRecord[]
}

export interface AppliedCuration {
  materials: MaterialRecord[]
  originals: MaterialRecord[]
  curation: CurationRecord
  head: (current: Snapshot) => CuratedHead
}

export class Library {
  readonly #db: Database
  readonly #blobs: Blobs
  readonly #history: History
  readonly #refs: UsageRefs
  readonly #proposals: ProposalStore
  readonly #now: () => number
  readonly #listeners = new Set<() => void>()
  readonly #removedListeners = new Set<(id: string) => void>()
  #revision = 1

  constructor(options: LibraryOptions) {
    this.#db = options.db
    this.#blobs = options.blobs
    this.#history = new History(options.db)
    this.#refs = new UsageRefs(options.blobs)
    this.#proposals = new ProposalStore(options.db)
    this.#now = options.now ?? Date.now
  }

  get blobs() {
    return this.#blobs
  }

  get revision() {
    return this.#revision
  }

  onChange(listener: () => void) {
    this.#listeners.add(listener)
  }

  onRemoved(listener: (id: string) => void) {
    this.#removedListeners.add(listener)
  }

  changed() {
    this.#revision += 1
    for (const listener of this.#listeners) listener()
  }

  #row(id: string) {
    return this.#db.prepare('SELECT * FROM styles WHERE id = ?').get(id) as StyleRow | undefined
  }

  #sections(id: string) {
    const rows = this.#db.prepare('SELECT section, text FROM sections WHERE style_id = ?').all(id) as unknown as {
      section: string
      text: string
    }[]
    return Object.fromEntries(rows.map((row) => [row.section, row.text]))
  }

  #captions(id: string) {
    return new Map(this.#exampleRows(id).map((row) => [row.id, row.caption]))
  }

  #exampleRows(id: string) {
    return this.#db
      .prepare('SELECT * FROM examples WHERE style_id = ? ORDER BY position, rowid')
      .all(id) as unknown as ExampleRow[]
  }

  #materialRows(id: string) {
    return this.#db
      .prepare('SELECT path, blob, size, kind FROM materials WHERE style_id = ? ORDER BY path')
      .all(id) as unknown as MaterialRecord[]
  }

  #brief(
    row: StyleRow,
    look: string,
    sectionExamples: Record<string, number>,
    exampleKinds: readonly ExampleKind[],
  ): StyleBrief {
    return {
      id: row.id,
      name: row.name,
      brand: row.brand === 1,
      cover: row.cover !== null,
      shownCover: shownCoverKind({ cover: row.cover !== null, look, exampleKinds }),
      look,
      sectionExamples,
      version: row.version,
      updatedAt: row.updated_at,
      deleted: row.deleted_at !== null,
    }
  }

  #detail(row: StyleRow): StyleDetail {
    const sections = this.#sections(row.id)
    const examples = this.#exampleRows(row.id).map(exampleOf)
    const totals = this.#db
      .prepare('SELECT COUNT(*) AS files, COALESCE(SUM(size), 0) AS bytes FROM materials WHERE style_id = ?')
      .get(row.id) as { files: number; bytes: number }
    const counted: Record<string, number> = {}
    for (const { section } of examples) if (section) counted[section] = (counted[section] ?? 0) + 1
    const change = this.#history.materialsChange(row.id)
    return {
      ...this.#brief(
        row,
        sections[STYLE_LOOK] ?? '',
        counted,
        examples.map((example) => example.kind),
      ),
      sections,
      examples,
      materials: { files: totals.files, bytes: totals.bytes },
      originals: this.#history.originalTotals(row.id, row.originals),
      curation: curationOf(row.curation).entries.length,
      draft: draftBriefOf(this.#db, row.id),
      materialsChange: change ? { from: change.from, to: change.to } : null,
      staleUsage: change
        ? this.#refs.stale(sections, this.#history.set(row.id, change.before), this.#history.set(row.id, change.after))
        : [],
    }
  }

  list(): StyleBrief[] {
    const rows = this.#db
      .prepare('SELECT * FROM styles WHERE deleted_at IS NULL ORDER BY created_at DESC, rowid DESC')
      .all() as unknown as StyleRow[]
    const looks = new Map(
      (
        this.#db.prepare('SELECT style_id, text FROM sections WHERE section = ?').all(STYLE_LOOK) as unknown as {
          style_id: string
          text: string
        }[]
      ).map((row) => [row.style_id, row.text]),
    )
    const counts = new Map<string, Record<string, number>>()
    const grouped = this.#db
      .prepare(
        'SELECT style_id, section, COUNT(*) AS n FROM examples WHERE section IS NOT NULL GROUP BY style_id, section',
      )
      .all() as unknown as { style_id: string; section: string; n: number }[]
    for (const row of grouped) counts.set(row.style_id, { ...counts.get(row.style_id), [row.section]: row.n })
    const kinds = new Map<string, ExampleKind[]>()
    const kindRows = this.#db.prepare('SELECT DISTINCT style_id, kind FROM examples').all() as unknown as {
      style_id: string
      kind: ExampleKind
    }[]
    for (const row of kindRows) kinds.set(row.style_id, [...(kinds.get(row.style_id) ?? []), row.kind])
    return rows.map((row) =>
      this.#brief(row, looks.get(row.id) ?? '', counts.get(row.id) ?? {}, kinds.get(row.id) ?? []),
    )
  }

  shownCoverSources(id: string) {
    const row = this.#row(id)
    if (!row) return null
    const examples = this.#exampleRows(id)
      .filter((example) => example.kind !== 'audio')
      .map((example) => ({
        kind: example.kind as 'image' | 'video',
        hash: example.blob,
        size: example.size,
        type: contentTypeOf(example.name, example.kind),
      }))
    return { name: row.name, cover: this.cover(id), examples, look: this.#sections(id)[STYLE_LOOK] ?? '' }
  }

  detail(id: string): StyleDetail | null {
    const row = this.#row(id)
    return row ? this.#detail(row) : null
  }

  has(id: string) {
    return this.#row(id) !== undefined
  }

  cover(id: string): StoredFile | null {
    const row = this.#row(id)
    if (!row?.cover || !row.cover_type) return null
    const size = this.#blobs.size(row.cover)
    return size === null ? null : { hash: row.cover, size, type: row.cover_type }
  }

  materials(id: string): MaterialFile[] {
    return this.#materialRows(id).map(fileOf)
  }

  material(id: string, path: string): (StoredFile & { path: string; kind: FileKind }) | null {
    const row = this.#db.prepare('SELECT * FROM materials WHERE style_id = ? AND path = ?').get(id, path) as
      | MaterialRow
      | undefined
    return row ? storedMaterial(row) : null
  }

  example(id: string, exampleId: string): (StoredFile & StyleExample) | null {
    const row = this.#db.prepare('SELECT * FROM examples WHERE style_id = ? AND id = ?').get(id, exampleId) as
      | ExampleRow
      | undefined
    return row ? { ...exampleOf(row), hash: row.blob, type: contentTypeOf(row.name, row.kind) } : null
  }

  history(id: string): VersionEntry[] | null {
    const row = this.#row(id)
    if (!row) return null
    this.#syncHistory(row)
    return this.#history.entries(id)
  }

  version(id: string, version: number): VersionDetail | null {
    const row = this.#row(id)
    if (!row) return null
    this.#syncHistory(row)
    return this.#history.detail(id, version)
  }

  versionMaterials(id: string, version: number): MaterialFile[] | null {
    const snapshot = this.#history.snapshot(id, version)
    return snapshot ? this.#history.set(id, snapshot.materials).map(fileOf) : null
  }

  versionMaterial(id: string, version: number, path: string): (StoredFile & { path: string; kind: FileKind }) | null {
    const snapshot = this.#history.snapshot(id, version)
    const row = snapshot ? this.#history.setFile(id, snapshot.materials, path) : null
    return row ? storedMaterial(row) : null
  }

  versionCover(id: string, version: number): StoredFile | null {
    const snapshot = this.#history.snapshot(id, version)
    if (!snapshot?.cover || !snapshot.coverType) return null
    const size = this.#blobs.size(snapshot.cover)
    return size === null ? null : { hash: snapshot.cover, size, type: snapshot.coverType }
  }

  compare(id: string, from: number, to: number): MaterialChanges | null {
    const before = this.#history.snapshot(id, from)
    const after = this.#history.snapshot(id, to)
    if (!before || !after) return null
    if (before.materials === after.materials) return { added: [], removed: [], changed: [] }
    return compareFiles(this.#history.set(id, before.materials), this.#history.set(id, after.materials))
  }

  compareWithHead(id: string, files: readonly NewMaterial[]): MaterialChanges {
    return compareFiles(this.#materialRows(id), files.map(recordOf))
  }

  #syncHistory(row: StyleRow) {
    if ((this.#history.latest(row.id)?.version ?? 0) >= row.version) return
    transaction(this.#db, () => {
      const current = this.#row(row.id)
      if (current) this.#history.sync(current, this.#materialRows(row.id))
    })
  }

  startHistory() {
    return transaction(this.#db, () => {
      const rows = this.#db.prepare('SELECT * FROM styles').all() as unknown as StyleRow[]
      let started = 0
      for (const row of rows) if (this.#history.sync(row, this.#materialRows(row.id))) started += 1
      return started
    })
  }

  fillOriginals() {
    return transaction(this.#db, () => this.#history.fillOriginals())
  }

  #result(id: string): StyleResult {
    const style = this.detail(id)
    return style ? { ok: true, style } : { ok: false, reason: 'missing', error: copyOf(libraryCopy).noStyle(id) }
  }

  insert(style: NewStyle, origin: Origin): string {
    const id = style.id ?? newStyleId(this.#now())
    const now = this.#now()
    const version = style.version ?? 1
    this.#db
      .prepare(
        'INSERT INTO styles (id, name, brand, cover, cover_type, version, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        id,
        style.name.trim(),
        style.brand ? 1 : 0,
        style.cover?.hash ?? null,
        style.cover?.type ?? null,
        version,
        style.createdAt ?? now,
        style.updatedAt ?? now,
        style.deletedAt ?? null,
      )
    const section = this.#db.prepare('INSERT INTO sections (style_id, section, text) VALUES (?, ?, ?)')
    for (const [key, text] of Object.entries(style.sections)) if (text.trim()) section.run(id, key, text.trim())
    const files = style.materials.map(recordOf)
    this.#writeMaterials(id, files)
    for (const [position, example] of style.examples.entries()) this.#insertExample(id, position, example)
    this.#history.writeSet(id, version, files)
    this.#history.writeOriginals(id, version, style.originals ? style.originals.map(recordOf) : files)
    this.#db
      .prepare('UPDATE styles SET originals = ?, curation = ? WHERE id = ?')
      .run(version, recordText(style.curation ?? EMPTY_RECORD), id)
    this.#history.write(id, version, { ...origin, at: style.updatedAt ?? now }, this.#history.head(id, version), {})
    if (style.proposals?.length) this.#proposals.restore(id, style.proposals, now)
    return id
  }

  #writeMaterials(id: string, files: readonly MaterialRecord[]) {
    this.#db.prepare('DELETE FROM materials WHERE style_id = ?').run(id)
    const material = this.#db.prepare('INSERT INTO materials (style_id, path, blob, size, kind) VALUES (?, ?, ?, ?, ?)')
    for (const file of files) material.run(id, file.path, file.blob, file.size, file.kind)
  }

  #insertExample(styleId: string, position: number, example: NewExample) {
    this.#db
      .prepare(
        'INSERT INTO examples (style_id, id, position, kind, source, name, blob, size, caption, section, counter) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        styleId,
        example.id ?? newExampleId(),
        position,
        example.kind,
        example.source,
        example.name,
        example.blob,
        example.size,
        (example.caption ?? '').trim(),
        example.section ?? null,
        example.counter ? 1 : 0,
      )
  }

  #writeExamples(id: string, examples: readonly ExampleRecord[]) {
    this.#db.prepare('DELETE FROM examples WHERE style_id = ?').run(id)
    for (const example of examples) this.#insertExample(id, example.position, example)
  }

  #writeHead(id: string, snapshot: Omit<Snapshot, 'materials'>) {
    this.#db
      .prepare(
        'UPDATE styles SET name = ?, brand = ?, cover = ?, cover_type = ?, originals = ?, curation = ? WHERE id = ?',
      )
      .run(
        snapshot.name,
        snapshot.brand ? 1 : 0,
        snapshot.cover,
        snapshot.coverType,
        snapshot.originals,
        recordText(snapshot.curation),
        id,
      )
    this.#db.prepare('DELETE FROM sections WHERE style_id = ?').run(id)
    const section = this.#db.prepare('INSERT INTO sections (style_id, section, text) VALUES (?, ?, ?)')
    for (const [key, text] of Object.entries(snapshot.sections)) if (text.trim()) section.run(id, key, text.trim())
    this.#writeExamples(id, snapshot.examples)
  }

  add(style: NewStyle, origin: Origin = { by: 'owner', action: 'create' }): StyleResult {
    const id = transaction(this.#db, () => this.insert(style, origin))
    this.changed()
    return this.#result(id)
  }

  coverOf(bytes: Uint8Array) {
    if (bytes.byteLength > STYLE_COVER_BYTES_LIMIT) return { ok: false as const, error: COVER_TOO_BIG() }
    const type = coverTypeOf(bytes)
    if (!type) return { ok: false as const, error: COVER_NOT_IMAGE() }
    return { ok: true as const, cover: { hash: this.#blobs.putBytes(bytes).hash, type } }
  }

  create(body: unknown, by: Author = 'owner'): StyleResult {
    const fields = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
    const problem = nameProblem(typeof fields.name === 'string' ? fields.name : '')
    if (problem) return invalid(problem)
    if (fields.look !== undefined && typeof fields.look !== 'string') return invalid(copyOf(libraryCopy).lookText)
    const lookProblem = sectionsProblem({ [STYLE_LOOK]: fields.look ?? '' })
    if (lookProblem) return invalid(lookProblem)
    const parsed = StyleCreate.safeParse(body)
    if (!parsed.success)
      return invalid(parsed.error.issues[0]?.path[0] === 'brand' ? BRAND_NOT_BOOLEAN() : COVER_NOT_IMAGE())
    const { coverPng, name, look, brand } = parsed.data
    let cover: NewStyle['cover'] = null
    if (coverPng) {
      const bytes = Buffer.from(coverPng, 'base64')
      if (coverTypeOf(bytes) !== 'image/png')
        return invalid(bytes.byteLength ? copyOf(libraryCopy).coverPng : COVER_NOT_IMAGE())
      const stored = this.coverOf(bytes)
      if (!stored.ok) return invalid(stored.error)
      cover = stored.cover
    }
    return this.add(
      { name, brand, sections: { [STYLE_LOOK]: look }, cover, materials: [], examples: [] },
      { by, action: 'create' },
    )
  }

  copy(id: string): StyleResult {
    const row = this.#row(id)
    if (!row) return this.#result(id)
    const name = `${row.name.slice(0, STYLE_NAME_LIMIT - COPY_SUFFIX().length)}${COPY_SUFFIX()}`
    const copied = transaction(this.#db, () =>
      this.insert(
        {
          name,
          brand: false,
          sections: this.#sections(id),
          cover: row.cover && row.cover_type ? { hash: row.cover, type: row.cover_type } : null,
          materials: this.#materialRows(id).map((file) => ({ ...file, hash: file.blob })),
          examples: this.#exampleRows(id),
          originals:
            row.originals === null
              ? null
              : this.#history.originals(id, row.originals).map((file) => ({ ...file, hash: file.blob })),
          curation: curationOf(row.curation),
        },
        { by: 'owner', action: 'copy' },
      ),
    )
    this.changed()
    return this.#result(copied)
  }

  update(id: string, change: StyleChange, version: number, by: Author = 'owner'): StyleResult {
    if (change.name !== undefined) {
      const problem = nameProblem(change.name, this.#row(id)?.name)
      if (problem) return invalid(problem)
    }
    if (change.sections) {
      const problem = sectionsProblem(change.sections, this.#sections(id))
      if (problem) return invalid(problem)
    }
    if (change.examples) {
      const problem = examplesProblem(change.examples)
      if (problem) return invalid(problem)
    }
    return this.#change(
      id,
      version,
      () => {
        if (change.name !== undefined || change.brand !== undefined) {
          this.#db
            .prepare('UPDATE styles SET name = COALESCE(?, name), brand = COALESCE(?, brand) WHERE id = ?')
            .run(change.name?.trim() ?? null, change.brand === undefined ? null : Number(change.brand), id)
        }
        const kept = this.#sections(id)
        for (const [section, text] of Object.entries(change.sections ?? {})) {
          if (text.trim() === kept[section]?.trim()) continue
          if (text.trim())
            this.#db
              .prepare('INSERT OR REPLACE INTO sections (style_id, section, text) VALUES (?, ?, ?)')
              .run(id, section, text.trim())
          else this.#db.prepare('DELETE FROM sections WHERE style_id = ? AND section = ?').run(id, section)
        }
        const known = new Set(this.#exampleRows(id).map((row) => row.id))
        for (const edit of change.examples ?? []) {
          if (!known.has(edit.id)) throw new Refusal(copyOf(libraryCopy).noExampleId(edit.id))
          if (edit.caption !== undefined)
            this.#db
              .prepare('UPDATE examples SET caption = ? WHERE style_id = ? AND id = ?')
              .run(edit.caption.trim(), id, edit.id)
          if (edit.section !== undefined)
            this.#db
              .prepare('UPDATE examples SET section = ? WHERE style_id = ? AND id = ?')
              .run(edit.section, id, edit.id)
        }
        return {}
      },
      [],
      { by, action: 'edit' },
    )
  }

  setCover(id: string, bytes: Uint8Array | null, version: number): StyleResult {
    let cover: NewStyle['cover'] = null
    if (bytes) {
      const stored = this.coverOf(bytes)
      if (!stored.ok) return invalid(stored.error)
      cover = stored.cover
    }
    return this.#change(
      id,
      version,
      (row) => {
        this.#db
          .prepare('UPDATE styles SET cover = ?, cover_type = ? WHERE id = ?')
          .run(cover?.hash ?? null, cover?.type ?? null, id)
        return { released: row.cover && row.cover !== cover?.hash ? [row.cover] : [] }
      },
      cover ? [cover.hash] : [],
    )
  }

  addExample(id: string, example: NewExample, version: number): StyleResult {
    return this.#change(
      id,
      version,
      () => {
        const last = this.#db.prepare('SELECT MAX(position) AS at FROM examples WHERE style_id = ?').get(id) as {
          at: number | null
        }
        this.#insertExample(id, (last.at ?? -1) + 1, example)
        return {}
      },
      [example.blob],
    )
  }

  dropExample(id: string, exampleId: string, version: number): StyleResult {
    return this.#change(id, version, () => {
      const row = this.#db
        .prepare('SELECT blob, source FROM examples WHERE style_id = ? AND id = ?')
        .get(id, exampleId) as { blob: string; source: ExampleSource } | undefined
      if (!row) throw new Refusal(copyOf(libraryCopy).noExample)
      if (row.source === 'materials') throw new Refusal(MATERIAL_EXAMPLE_KEPT())
      this.#db.prepare('DELETE FROM examples WHERE style_id = ? AND id = ?').run(id, exampleId)
      return { released: [row.blob] }
    })
  }

  replaceAll(id: string, style: NewStyle, version: number): StyleResult {
    const records = style.materials.map(recordOf)
    const examples = style.examples.map((example, position) => ({
      ...example,
      id: example.id ?? newExampleId(),
      position,
      caption: (example.caption ?? '').trim(),
      section: example.section ?? null,
      counter: example.counter ? 1 : 0,
    }))
    const sections = Object.fromEntries(Object.entries(style.sections).map(([key, text]) => [key, text.trim()]))
    return this.#change(
      id,
      version,
      (row) => {
        const current = this.#history.latest(id)?.materials ?? row.version
        const same = sameFiles(this.#history.set(id, current), records)
        const since = same ? current : row.version + 1
        if (!same) {
          this.#history.writeSet(id, since, records)
          this.#writeMaterials(id, records)
        }
        const originals = (style.originals ?? style.materials).map(recordOf)
        const sameOriginals = row.originals !== null && sameFiles(this.#history.originals(id, row.originals), originals)
        if (!sameOriginals) this.#history.writeOriginals(id, row.version + 1, originals)
        this.#writeHead(id, {
          name: style.name.trim(),
          brand: style.brand,
          cover: style.cover?.hash ?? null,
          coverType: style.cover?.type ?? null,
          sections,
          examples,
          originals: sameOriginals ? row.originals : row.version + 1,
          curation: style.curation ?? EMPTY_RECORD,
        })
        if (style.proposals?.length) this.#proposals.restore(id, style.proposals, this.#now())
        return { materials: since }
      },
      [
        ...records.map((file) => file.blob),
        ...examples.map((example) => example.blob),
        ...(style.originals ?? []).map((file) => file.hash),
      ],
      { by: 'owner', action: 'import' },
    )
  }

  proposals(filter: { styleId?: string; batch?: string; status?: ProposalStatus }): StyleProposal[] {
    const styles = new Map<
      string,
      { name: string; brand: boolean; sections: Record<string, string>; captions: ReadonlyMap<string, string> }
    >()
    return this.#proposals.rows(filter).flatMap((row) => {
      let style = styles.get(row.style_id)
      if (!style) {
        const found = this.#row(row.style_id)
        if (!found) return []
        style = {
          name: found.name,
          brand: found.brand === 1,
          sections: this.#sections(row.style_id),
          captions: this.#captions(row.style_id),
        }
        styles.set(row.style_id, style)
      }
      return [proposalOf(row, style.name, style.sections[row.section] ?? '', style.captions, style.brand)]
    })
  }

  proposal(proposalId: string): StyleProposal | null {
    const row = this.#proposals.row(proposalId)
    const style = row ? this.#row(row.style_id) : undefined
    if (!row || !style) return null
    return proposalOf(
      row,
      style.name,
      this.#sections(row.style_id)[row.section] ?? '',
      this.#captions(row.style_id),
      style.brand === 1,
    )
  }

  proposalFile(proposalId: string): StoredFile | null {
    const row = this.#proposals.row(proposalId)
    if (!row?.blob || !row.blob_kind) return null
    const size = this.#blobs.size(row.blob)
    return size === null
      ? null
      : { hash: row.blob, size, type: contentTypeOf(row.blob_name ?? row.blob, row.blob_kind) }
  }

  records(styleId: string) {
    return this.#proposals.records(styleId)
  }

  propose(styleId: string, items: readonly NewProposal[], origin: ProposalOrigin): ProposeResult {
    const row = this.#row(styleId)
    if (!row) return { ok: false, error: copyOf(libraryCopy).noStyleIn(styleId) }
    if (row.deleted_at !== null) return { ok: false, error: copyOf(libraryCopy).deleted(row.name) }
    const batch = newBatchId()
    const refused: { index: number; reason: string }[] = []
    const created: string[] = []
    transaction(this.#db, () => {
      const sections = this.#sections(styleId)
      const at = this.#now()
      for (const [index, item] of items.entries()) {
        const reason = this.#proposals.screen(styleId, item, sections[item.section] ?? '')
        if (reason) refused.push({ index, reason })
        else created.push(this.#proposals.insert(styleId, batch, index, item, origin, at))
      }
    })
    this.sweep(
      items.flatMap((item, index) =>
        item.example && refused.some((r) => r.index === index) ? [item.example.blob] : [],
      ),
    )
    if (created.length) this.changed()
    return { ok: true, batch, proposals: this.proposals({ batch }), refused }
  }

  adopt(proposalId: string, text?: string, wantedTier?: StyleTier): ProposalResult {
    const row = this.#proposals.row(proposalId)
    if (!row) return { ok: false, error: copyOf(libraryCopy).noProposal(proposalId) }
    if (row.status !== 'pending')
      return { ok: false, error: row.status === 'adopted' ? copyOf(libraryCopy).adopted : copyOf(libraryCopy).rejected }
    const style = this.#row(row.style_id)
    if (!style || style.deleted_at !== null) return { ok: false, error: copyOf(libraryCopy).styleDeleted }
    const finalText = (text ?? row.text).trim()
    const edited = text !== undefined && finalText !== row.text.trim()
    const example = isExampleKind(row.kind)
    const tier = example ? null : (wantedTier ?? row.tier)
    const placed = tier ? { tier, fallback: defaultStyleTier(row.section, style.brand === 1) } : null
    const conflict = proposalOf(row, style.name, '', new Map()).conflict
    const caption = example ? withConflictNote(finalText, conflict) : ''
    if (example && caption.length > CAPTION_LIMIT)
      return { ok: false, error: copyOf(libraryCopy).captionTooLong(CAPTION_LIMIT) }
    if (!finalText && !row.find) return { ok: false, error: PROPOSAL_EMPTY() }
    if (example && !row.find && (!row.blob || !row.blob_kind || this.#blobs.size(row.blob) === null))
      return { ok: false, error: copyOf(libraryCopy).exampleFileLost }
    const exampleId = example ? (row.find ?? newExampleId()) : null
    const result = this.#change(
      row.style_id,
      style.version,
      (current) => {
        const released: string[] = []
        if (example && row.find) {
          const target = this.#db
            .prepare('SELECT blob, source FROM examples WHERE style_id = ? AND id = ?')
            .get(row.style_id, row.find) as { blob: string; source: ExampleSource } | undefined
          if (!target) throw new Refusal(PROPOSAL_STALE())
          if (!caption) {
            if (target.source === 'materials') throw new Refusal(MATERIAL_EXAMPLE_KEPT())
            this.#db.prepare('DELETE FROM examples WHERE style_id = ? AND id = ?').run(row.style_id, row.find)
            released.push(target.blob)
          } else
            this.#db
              .prepare('UPDATE examples SET caption = ?, counter = ? WHERE style_id = ? AND id = ?')
              .run(caption, row.kind === 'counter' ? 1 : 0, row.style_id, row.find)
        } else if (example) {
          const last = this.#db
            .prepare('SELECT MAX(position) AS at FROM examples WHERE style_id = ?')
            .get(row.style_id) as {
            at: number | null
          }
          this.#insertExample(row.style_id, (last.at ?? -1) + 1, {
            id: exampleId ?? undefined,
            kind: row.blob_kind as ExampleKind,
            source: 'added',
            name: row.blob_name ?? `${row.id}.jpg`,
            blob: row.blob as string,
            size: row.blob_size ?? 0,
            caption,
            section: row.section,
            counter: row.kind === 'counter',
          })
        } else {
          const next = appliedText(
            this.#sections(row.style_id)[row.section] ?? '',
            row.find,
            finalText,
            conflict,
            placed,
          )
          if (next === null) throw new Refusal(PROPOSAL_STALE())
          const problem = sectionsProblem({ [row.section]: next })
          if (problem) throw new Refusal(problem)
          if (next.trim())
            this.#db
              .prepare('INSERT OR REPLACE INTO sections (style_id, section, text) VALUES (?, ?, ?)')
              .run(row.style_id, row.section, next.trim())
          else
            this.#db.prepare('DELETE FROM sections WHERE style_id = ? AND section = ?').run(row.style_id, row.section)
        }
        this.#proposals.adopted(row.id, finalText, edited, current.version + 1, this.#now(), exampleId, tier)
        return { released }
      },
      [],
      { by: 'adopted', action: 'adopt', proposal: row.id },
    )
    if (!result.ok) return { ok: false, error: result.error }
    if (this.#proposals.row(row.id)?.status === 'pending') {
      this.#proposals.adopted(row.id, finalText, edited, result.style.version, this.#now(), exampleId, tier)
      this.changed()
    }
    const adopted = this.proposal(row.id)
    return adopted ? { ok: true, proposal: adopted } : { ok: false, error: copyOf(libraryCopy).noProposal(proposalId) }
  }

  reject(proposalId: string): ProposalResult {
    const row = this.#proposals.row(proposalId)
    if (!row) return { ok: false, error: copyOf(libraryCopy).noProposal(proposalId) }
    if (row.status !== 'pending')
      return { ok: false, error: row.status === 'adopted' ? copyOf(libraryCopy).adopted : copyOf(libraryCopy).rejected }
    this.#proposals.rejected(row.id, this.#now())
    this.changed()
    const rejected = this.proposal(row.id)
    return rejected
      ? { ok: true, proposal: rejected }
      : { ok: false, error: copyOf(libraryCopy).noProposal(proposalId) }
  }

  restore(id: string, to: number, version: number): StyleResult {
    return this.#change(
      id,
      version,
      () => {
        const target = this.#history.snapshot(id, to)
        if (!target) throw new Refusal(copyOf(libraryCopy).noVersion(to))
        const current = this.#history.latest(id)?.materials
        if (target.materials !== current) this.#writeMaterials(id, this.#history.set(id, target.materials))
        this.#writeHead(id, target)
        return { materials: target.materials }
      },
      [],
      { by: 'owner', action: 'restore', source: to },
    )
  }

  remove(id: string, version: number): StyleResult {
    const result = this.#change(
      id,
      version,
      () => {
        this.#db.prepare('UPDATE styles SET deleted_at = ? WHERE id = ?').run(this.#now(), id)
        return {}
      },
      [],
      { by: 'owner', action: 'delete' },
    )
    if (result.ok) for (const listener of this.#removedListeners) listener(id)
    return result
  }

  headOf(id: string): Snapshot | null {
    const row = this.#row(id)
    if (!row) return null
    return this.#history.head(id, this.#history.latest(id)?.materials ?? row.version)
  }

  originals(id: string): MaterialFile[] {
    const row = this.#row(id)
    return row ? this.#history.originals(id, row.originals).map(fileOf) : []
  }

  original(id: string, path: string): (StoredFile & { path: string; kind: FileKind }) | null {
    const row = this.#row(id)
    const file = row ? this.#history.originalFile(id, row.originals, path) : null
    return file ? storedMaterial(file) : null
  }

  originalRecords(id: string): MaterialRecord[] {
    const row = this.#row(id)
    return row ? this.#history.originals(id, row.originals) : []
  }

  materialRecords(id: string): MaterialRecord[] {
    return this.#materialRows(id)
  }

  versionOriginals(id: string, version: number): MaterialFile[] | null {
    const snapshot = this.#history.snapshot(id, version)
    return snapshot ? this.#history.originals(id, snapshot.originals).map(fileOf) : null
  }

  versionOriginal(id: string, version: number, path: string): (StoredFile & { path: string; kind: FileKind }) | null {
    const snapshot = this.#history.snapshot(id, version)
    const file = snapshot ? this.#history.originalFile(id, snapshot.originals, path) : null
    return file ? storedMaterial(file) : null
  }

  compareOriginals(id: string, from: number, to: number): MaterialChanges | null {
    const before = this.#history.snapshot(id, from)
    const after = this.#history.snapshot(id, to)
    if (!before || !after) return null
    if (before.originals === after.originals) return { added: [], removed: [], changed: [] }
    return compareFiles(this.#history.originals(id, before.originals), this.#history.originals(id, after.originals))
  }

  record(id: string): CurationRecord {
    return curationOf(this.#row(id)?.curation)
  }

  mentions(id: string, record: CurationRecord): CurationMention[] {
    const sections = this.#sections(id)
    const files = [...this.#materialRows(id), ...this.originalRecords(id)]
    const owners = new Map<string, Set<string>>()
    for (const file of files) {
      const base = baseName(file.path)
      owners.set(base, (owners.get(base) ?? new Set()).add(file.path))
    }
    return record.entries.flatMap((entry) => {
      const names = [entry.path, entry.original].flatMap((path) => {
        if (!path) return []
        const base = baseName(path)
        return (owners.get(base)?.size ?? 0) <= 1 && base !== path ? [path, base] : [path]
      })
      const named = Object.entries(sections)
        .filter(([, text]) => names.some((name) => mentions(text, name)))
        .map(([section]) => section)
      return named.length ? [{ entry: entry.id, sections: named }] : []
    })
  }

  revert(id: string, entryId: string, version: number): StyleResult {
    return this.#change(
      id,
      version,
      (row) => {
        const record = curationOf(row.curation)
        const entry = record.entries.find((item) => item.id === entryId)
        if (!entry) throw new Refusal(CURATION_ENTRY_GONE())
        const files = new Map(this.#materialRows(id).map((file) => [file.path, file]))
        const original = entry.original ? this.#history.originalFile(id, row.originals, entry.original) : null
        if (entry.original && !original) throw new Refusal(copyOf(libraryCopy).noOriginal(entry.original))
        if (entry.path) files.delete(entry.path)
        if (original) files.set(original.path, original)
        const records = [...files.values()]
        const since = row.version + 1
        this.#history.writeSet(id, since, records)
        this.#writeMaterials(id, records)
        this.#writeExamples(id, followMaterials(this.#exampleRows(id), records))
        const next = {
          ...record,
          entries: record.entries.filter((item) => item.id !== entryId),
          restored: withRestored(
            record.restored,
            entry,
            (path) => this.#history.originalFile(id, row.originals, path)?.blob ?? null,
          ),
        }
        this.#db.prepare('UPDATE styles SET curation = ? WHERE id = ?').run(recordText(next), id)
        return { materials: since, changes: { reverted: entryLabel(entry) } }
      },
      [],
      { by: 'owner', action: 'revert' },
    )
  }

  applyCuration(id: string, applied: AppliedCuration): StyleResult {
    const row = this.#row(id)
    if (!row) return this.#result(id)
    return this.#change(
      id,
      row.version,
      (current) => {
        const snapshot = this.#history.snapshot(id, current.version)
        if (!snapshot) throw new Error(copyOf(libraryCopy).noRecord(id, current.version))
        const head = applied.head(snapshot)
        const since = current.version + 1
        const same = sameFiles(this.#history.set(id, snapshot.materials), applied.materials)
        const materials = same ? snapshot.materials : since
        if (!same) {
          this.#history.writeSet(id, since, applied.materials)
          this.#writeMaterials(id, applied.materials)
        }
        const sameOriginals =
          snapshot.originals !== null && sameFiles(this.#history.originals(id, snapshot.originals), applied.originals)
        if (!sameOriginals) this.#history.writeOriginals(id, since, applied.originals)
        this.#writeHead(id, {
          ...head,
          brand: current.brand === 1,
          originals: sameOriginals ? snapshot.originals : since,
          curation: applied.curation,
        })
        return { materials }
      },
      [...applied.materials.map((file) => file.blob), ...applied.originals.map((file) => file.blob)],
      { by: 'assistant', action: 'recurate' },
    )
  }

  sweep(hashes: Iterable<string>) {
    const used = this.#db.prepare(
      'SELECT 1 FROM styles WHERE cover = ? UNION ALL SELECT 1 FROM examples WHERE blob = ? UNION ALL SELECT 1 FROM materials WHERE blob = ? UNION ALL SELECT 1 FROM proposals WHERE blob = ? LIMIT 1',
    )
    for (const hash of new Set(hashes))
      if (!used.get(hash, hash, hash, hash) && !this.#history.isUsed(hash)) this.#blobs.drop(hash)
  }

  #change(
    id: string,
    version: number,
    write: (row: StyleRow) => Written,
    added: string[] = [],
    origin: Origin = OWNER_EDIT,
  ): StyleResult {
    let released: string[] = []
    let refused: StyleResult | null = null
    try {
      refused = transaction(this.#db, (): StyleResult | null => {
        const row = this.#row(id)
        if (!row) return this.#result(id)
        if (row.deleted_at !== null)
          return { ok: false, reason: 'deleted', error: copyOf(libraryCopy).deleted(row.name) }
        if (row.version !== version) {
          return {
            ok: false,
            reason: 'stale',
            error: copyOf(libraryCopy).changedElsewhere(row.name),
            current: this.#detail(row),
          }
        }
        this.#history.sync(row, this.#materialRows(id))
        const before = this.#history.snapshot(id, row.version)
        if (!before) throw new Error(copyOf(libraryCopy).noRecord(id, row.version))
        const written = write(row)
        released = written.released ?? []
        const materials = written.materials ?? before.materials
        const after = this.#history.head(id, materials)
        const files =
          materials === before.materials
            ? null
            : compareFiles(this.#history.set(id, before.materials), this.#history.set(id, materials))
        const originals =
          before.originals === after.originals
            ? null
            : compareFiles(this.#history.originals(id, before.originals), this.#history.originals(id, after.originals))
        const changes = { ...changesBetween(before, after, files, originals), ...written.changes }
        if (isEmptyChange(changes) && origin.action !== 'delete') throw new Unchanged()
        const at = this.#now()
        this.#db.prepare('UPDATE styles SET version = ?, updated_at = ? WHERE id = ?').run(row.version + 1, at, id)
        this.#history.write(id, row.version + 1, { ...origin, at }, after, changes)
        return null
      })
    } catch (error) {
      this.sweep(added)
      if (error instanceof Unchanged) return this.#result(id)
      if (error instanceof Refusal) return invalid(error.message)
      throw error
    }
    if (refused) {
      this.sweep(added)
      return refused
    }
    this.sweep(released)
    this.changed()
    return this.#result(id)
  }
}

export const CURATION_ENTRY_GONE = (): string => copyOf(libraryCopy).noCurationEntry

function baseName(path: string) {
  return path.slice(path.lastIndexOf('/') + 1)
}

class Refusal extends Error {}

class Unchanged extends Error {}

export function storedMaterial(row: MaterialRecord) {
  return { path: row.path, hash: row.blob, size: row.size, kind: row.kind, type: contentTypeOf(row.path, row.kind) }
}
