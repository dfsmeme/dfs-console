import { newStyleId, STYLE_COVER_BYTES_LIMIT, STYLE_LOOK, STYLE_OVERVIEW } from '@dfs/contracts'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import { transaction } from '@dfs/plugin-server/database'
import {
  CAPTION_LIMIT,
  type CarryNote,
  CURATION_EDITS_LIMIT,
  CURATION_REASON_LIMIT,
  CURATION_WRITE_BYTES_LIMIT,
  type CurationRecord,
  type DraftBrief,
  type DraftDetail,
  type DraftKind,
  type DraftThread,
  type ExampleEdit,
  type MaterialFile,
  PACKAGE_ENTRIES_LIMIT,
  PACKAGE_UNPACKED_LIMIT,
  type StyleResult,
} from '../shared/api.ts'
import { draftsText } from './agent-text/drafts.ts'
import { readHead } from './blobs.ts'
import {
  addedProse,
  byPath,
  type CurationState,
  carryOver,
  entriesOf,
  entryLabel,
  heldReason,
  MATERIAL_KEY,
  markRestored,
  nextRestored,
  ORIGINAL_KEY,
  type PlainEntry,
  PROSE_ONLY_TECHNICAL,
  type RestoredSplit,
  recordFrom,
  splitRestored,
  usedReasons,
  usedSources,
} from './curation.ts'
import type { Database } from './db.ts'
import { coverTypeOf, decodeText, kindOf } from './files.ts'
import { compareFiles, type ExampleRecord, exampleOf, fileOf, type MaterialRecord, type Snapshot } from './history.ts'
import type { CuratedHead, Library, NewMaterial } from './library.ts'
import { examplesProblem, nameProblem, sectionsProblem } from './library.ts'
import { followMaterials, materialExamples, newExampleId } from './material-examples.ts'
import type { Media } from './media.ts'
import { cleanEntryPath } from './zip.ts'

const say = () => agentCopy(draftsText)

export type DraftSide = 'originals' | 'materials'

export const NO_DRAFT = (): string => say().k37
export const DRAFT_EXISTS = (): string => say().k36
export const REASON_NEEDED = (): string => say().k35
export const USAGE_NEEDED = (): string => say().k34

interface DraftRow {
  style_id: string
  kind: DraftKind
  base: number | null
  name: string
  cover: string | null
  cover_type: string | null
  sections: string
  examples: string
  base_head: string | null
  sources: string
  reasons: string
  carried: string
  review: string
  source: string
  thread: string | null
  created_at: number
  updated_at: number
}

interface BaseHead {
  name: string
  cover: string | null
  coverType: string | null
  sections: Record<string, string>
  examples: ExampleRecord[]
}

function parse<T>(text: string | null, fallback: T): T {
  if (!text) return fallback
  try {
    return JSON.parse(text) as T
  } catch {
    return fallback
  }
}

function totals(files: readonly MaterialRecord[]) {
  return { files: files.length, bytes: files.reduce((sum, file) => sum + file.size, 0) }
}

function briefOf(db: Database, row: DraftRow): DraftBrief {
  return {
    id: row.style_id,
    kind: row.kind,
    name: row.name,
    cover: row.cover !== null,
    base: row.base,
    source: row.source,
    originals: totals(filesOf(db, row.style_id, 'originals')),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    thread: parse<DraftThread | null>(row.thread, null),
  }
}

function filesOf(db: Database, id: string, side: DraftSide) {
  return db
    .prepare('SELECT path, blob, size, kind FROM draft_files WHERE style_id = ? AND side = ? ORDER BY path')
    .all(id, side) as unknown as MaterialRecord[]
}

export function draftBriefOf(db: Database, id: string): DraftBrief | null {
  const row = db.prepare('SELECT * FROM drafts WHERE style_id = ?').get(id) as DraftRow | undefined
  return row ? briefOf(db, row) : null
}

export interface StartImport {
  id?: string
  name: string
  source: string
  originals: readonly NewMaterial[]
  cover: { hash: string; type: string } | null
}

export interface WriteInput {
  path: string
  text?: string
  edits?: readonly { find: string; replace: string }[]
  from?: string
  reason: string
}

export interface DraftUpdate {
  name?: string
  sections?: Record<string, string>
  examples?: readonly (Pick<ExampleEdit, 'id'> & Partial<ExampleEdit>)[]
  cover?: string | null
}

export type DraftWrite =
  | { ok: true; entry: PlainEntry | null; detail: DraftDetail; note?: string }
  | { ok: false; error: string }

export type DraftFinish =
  | { ok: true; style: Extract<StyleResult, { ok: true }>['style']; record: CurationRecord; merged: string[] }
  | { ok: false; error: string }

export interface DraftsOptions {
  db: Database
  library: Library
  media: Pick<Media, 'coverFrom'>
  now?: () => number
}

class DraftRefusal extends Error {}

export class Drafts {
  readonly #db: Database
  readonly #library: Library
  readonly #media: Pick<Media, 'coverFrom'>
  readonly #now: () => number

  constructor(options: DraftsOptions) {
    this.#db = options.db
    this.#library = options.library
    this.#media = options.media
    this.#now = options.now ?? Date.now
  }

  #row(id: string) {
    return this.#db.prepare('SELECT * FROM drafts WHERE style_id = ?').get(id) as DraftRow | undefined
  }

  has(id: string) {
    return this.#row(id) !== undefined
  }

  thread(id: string): DraftThread | null {
    const row = this.#row(id)
    return row ? parse<DraftThread | null>(row.thread, null) : null
  }

  files(id: string, side: DraftSide): MaterialFile[] {
    return filesOf(this.#db, id, side).map(fileOf)
  }

  records(id: string, side: DraftSide) {
    return filesOf(this.#db, id, side)
  }

  file(id: string, side: DraftSide, path: string): MaterialRecord | null {
    const row = this.#db
      .prepare('SELECT path, blob, size, kind FROM draft_files WHERE style_id = ? AND side = ? AND path = ?')
      .get(id, side, path) as MaterialRecord | undefined
    return row ?? null
  }

  cover(id: string) {
    const row = this.#row(id)
    if (!row?.cover || !row.cover_type) return null
    const size = this.#library.blobs.size(row.cover)
    return size === null ? null : { hash: row.cover, size, type: row.cover_type }
  }

  briefs(kind?: DraftKind): DraftBrief[] {
    const rows = this.#db
      .prepare('SELECT * FROM drafts ORDER BY created_at DESC, rowid DESC')
      .all() as unknown as DraftRow[]
    return rows.filter((row) => !kind || row.kind === kind).map((row) => briefOf(this.#db, row))
  }

  #state(row: DraftRow): CurationState {
    return {
      originals: byPath(filesOf(this.#db, row.style_id, 'originals')),
      materials: byPath(filesOf(this.#db, row.style_id, 'materials')),
      sources: parse<Record<string, string>>(row.sources, {}),
      reasons: parse<Record<string, string>>(row.reasons, {}),
    }
  }

  #previous(row: DraftRow): CurationRecord | null {
    return row.kind === 'package' ? this.#library.record(row.style_id) : null
  }

  #restored(row: DraftRow, state: Pick<CurationState, 'originals'>): RestoredSplit {
    const previous = this.#previous(row)
    return previous ? splitRestored(previous.restored, state.originals) : { held: [], changed: [] }
  }

  detail(id: string): DraftDetail | null {
    const row = this.#row(id)
    if (!row) return null
    const state = this.#state(row)
    const previous = this.#previous(row)
    const restored = this.#restored(row, state)
    const entries = entriesOf(state)
    const record = markRestored(recordFrom(entries, previous, row.base), restored.changed)
    record.restored = nextRestored(restored, entries, state.originals)
    const sections = parse<Record<string, string>>(row.sections, {})
    const originals = [...state.originals.values()]
    return {
      ...briefOf(this.#db, row),
      materials: totals([...state.materials.values()]),
      record,
      usage: Object.keys(sections).filter((key) => sections[key]?.trim()),
      examples: parse<ExampleRecord[]>(row.examples, []).length,
      carried: parse<CarryNote[]>(row.carried, []),
      review: parse<CarryNote[]>(row.review, []),
      restored: [
        ...restored.held.map((file) => ({ path: file.path, changed: false })),
        ...restored.changed.map((file) => ({ path: file.path, changed: true })),
      ],
      originalsChange: row.kind === 'package' ? compareFiles(this.#library.originalRecords(id), originals) : null,
    }
  }

  sections(id: string) {
    const row = this.#row(id)
    return row ? parse<Record<string, string>>(row.sections, {}) : null
  }

  examples(id: string) {
    const row = this.#row(id)
    return row ? parse<ExampleRecord[]>(row.examples, []).map(exampleOf) : null
  }

  example(id: string, exampleId: string) {
    const row = this.#row(id)
    return row ? (parse<ExampleRecord[]>(row.examples, []).find((example) => example.id === exampleId) ?? null) : null
  }

  #insert(
    row: Omit<DraftRow, 'created_at' | 'updated_at' | 'thread'>,
    originals: readonly MaterialRecord[],
    materials: Iterable<MaterialRecord>,
  ) {
    const now = this.#now()
    this.#db
      .prepare(
        'INSERT INTO drafts (style_id, kind, base, name, cover, cover_type, sections, examples, base_head, sources, reasons, carried, review, source, thread, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)',
      )
      .run(
        row.style_id,
        row.kind,
        row.base,
        row.name,
        row.cover,
        row.cover_type,
        row.sections,
        row.examples,
        row.base_head,
        row.sources,
        row.reasons,
        row.carried,
        row.review,
        row.source,
        now,
        now,
      )
    this.#writeSide(row.style_id, 'originals', originals)
    this.#writeSide(row.style_id, 'materials', [...materials])
  }

  #writeSide(id: string, side: DraftSide, files: readonly MaterialRecord[]) {
    this.#db.prepare('DELETE FROM draft_files WHERE style_id = ? AND side = ?').run(id, side)
    const insert = this.#db.prepare(
      'INSERT INTO draft_files (style_id, side, path, blob, size, kind) VALUES (?, ?, ?, ?, ?, ?)',
    )
    for (const file of files) insert.run(id, side, file.path, file.blob, file.size, file.kind)
  }

  startImport(input: StartImport): DraftDetail {
    const id = input.id ?? newStyleId(this.#now())
    const originals = input.originals.map((file) => ({
      path: file.path,
      blob: file.hash,
      size: file.size,
      kind: file.kind,
    }))
    const examples: ExampleRecord[] = materialExamples(input.originals).map((example, position) => ({
      id: newExampleId(),
      position,
      kind: example.kind,
      source: example.source,
      name: example.name,
      blob: example.blob,
      size: example.size,
      caption: '',
      section: null,
      counter: 0,
    }))
    transaction(this.#db, () =>
      this.#insert(
        {
          style_id: id,
          kind: 'import',
          base: null,
          name: input.name.trim(),
          cover: input.cover?.hash ?? null,
          cover_type: input.cover?.type ?? null,
          sections: '{}',
          examples: JSON.stringify(examples),
          base_head: null,
          sources: '{}',
          reasons: '{}',
          carried: '[]',
          review: '[]',
          source: input.source,
        },
        originals,
        originals,
      ),
    )
    this.#library.changed()
    return this.detail(id) as DraftDetail
  }

  startPackage(id: string, source: string, files: readonly NewMaterial[]): DraftDetail | string {
    const style = this.#library.detail(id)
    if (!style) return say().k33(id)
    if (style.deleted) return say().k32(style.name)
    if (this.has(id)) return DRAFT_EXISTS()
    const snapshot = this.#library.version(id, style.version)
    if (!snapshot) return say().k31(id, style.version)
    const previous = this.#library.record(id)
    const oldOriginals = byPath(this.#library.originalRecords(id))
    const newOriginals = byPath(
      files.map((file) => ({ path: file.path, blob: file.hash, size: file.size, kind: file.kind })),
    )
    const oldMaterials = byPath(this.#library.materialRecords(id))
    const carried = carryOver(previous.entries, oldOriginals, newOriginals, oldMaterials)
    const head = this.#library.headOf(id)
    if (!head) return say().k30(id)
    const base: BaseHead = {
      name: head.name,
      cover: head.cover,
      coverType: head.coverType,
      sections: head.sections,
      examples: head.examples,
    }
    const materials = [...carried.materials.values()]
    const examples = followMaterials(head.examples, materials)
    transaction(this.#db, () =>
      this.#insert(
        {
          style_id: id,
          kind: 'package',
          base: style.version,
          name: head.name,
          cover: head.cover,
          cover_type: head.coverType,
          sections: JSON.stringify(head.sections),
          examples: JSON.stringify(examples),
          base_head: JSON.stringify(base),
          sources: JSON.stringify(carried.sources),
          reasons: JSON.stringify(carried.reasons),
          carried: JSON.stringify(carried.carried),
          review: JSON.stringify(carried.review),
          source,
        },
        [...newOriginals.values()],
        materials,
      ),
    )
    this.#library.changed()
    return this.detail(id) as DraftDetail
  }

  setThread(id: string, thread: DraftThread) {
    const row = this.#row(id)
    if (!row) return false
    this.#db.prepare('UPDATE drafts SET thread = ? WHERE style_id = ?').run(JSON.stringify(thread), id)
    this.#library.changed()
    return true
  }

  #save(row: DraftRow, state: CurationState, extra: Partial<Pick<DraftRow, 'examples'>> = {}) {
    const materials = [...state.materials.values()]
    const examples =
      extra.examples ?? JSON.stringify(followMaterials(parse<ExampleRecord[]>(row.examples, []), materials))
    this.#writeSide(row.style_id, 'materials', materials)
    this.#db
      .prepare('UPDATE drafts SET sources = ?, reasons = ?, examples = ?, updated_at = ? WHERE style_id = ?')
      .run(JSON.stringify(usedSources(state)), JSON.stringify(usedReasons(state)), examples, this.#now(), row.style_id)
  }

  #limits(state: CurationState) {
    const files = [...state.materials.values()]
    if (files.length > PACKAGE_ENTRIES_LIMIT) throw new DraftRefusal(say().k29(PACKAGE_ENTRIES_LIMIT))
    const bytes = files.reduce((sum, file) => sum + file.size, 0)
    if (bytes > PACKAGE_UNPACKED_LIMIT)
      throw new DraftRefusal(say().k28(Math.round(PACKAGE_UNPACKED_LIMIT / 1_000_000_000)))
  }

  #edit(
    id: string,
    run: (row: DraftRow, state: CurationState) => { entry: PlainEntry | null; note?: string; hashes?: string[] },
  ): DraftWrite {
    let added: string[] = []
    let released: string[] = []
    try {
      const done = transaction(this.#db, () => {
        const row = this.#row(id)
        if (!row) throw new DraftRefusal(NO_DRAFT())
        const state = this.#state(row)
        const before = new Set([...state.materials.values()].map((file) => file.blob))
        const result = run(row, state)
        added = result.hashes ?? []
        this.#limits(state)
        const after = new Set([...state.materials.values()].map((file) => file.blob))
        released = [...before].filter((hash) => !after.has(hash))
        this.#save(row, state)
        return result
      })
      this.#library.sweep(released)
      this.#library.changed()
      const detail = this.detail(id) as DraftDetail
      return { ok: true, entry: done.entry, detail, ...(done.note ? { note: done.note } : {}) }
    } catch (error) {
      this.#library.sweep(added)
      if (error instanceof DraftRefusal) return { ok: false, error: error.message }
      throw error
    }
  }

  write(id: string, input: WriteInput): DraftWrite {
    const reason = input.reason?.trim() ?? ''
    if (!reason) return { ok: false, error: REASON_NEEDED() }
    if (reason.length > CURATION_REASON_LIMIT) return { ok: false, error: say().k27(CURATION_REASON_LIMIT) }
    const cleaned = cleanEntryPath(input.path ?? '')
    if (!cleaned.ok) return { ok: false, error: say().k26(cleaned.reason) }
    if (cleaned.directory || !cleaned.path) return { ok: false, error: say().k25 }
    const path = cleaned.path
    const from = input.from === undefined ? undefined : cleanEntryPath(input.from)
    if (from && (!from.ok || from.directory)) return { ok: false, error: say().k24 }
    if (input.edits !== undefined && (!Array.isArray(input.edits) || input.edits.length > CURATION_EDITS_LIMIT))
      return { ok: false, error: say().k23(CURATION_EDITS_LIMIT) }
    const blobs = this.#library.blobs
    return this.#edit(id, (row, state) => {
      const clash = [...state.materials.keys()].find(
        (other) => other !== path && other.toLowerCase() === path.toLowerCase(),
      )
      if (clash) throw new DraftRefusal(say().k22(clash))
      const fromPath = from?.ok ? from.path : undefined
      if (fromPath && !state.originals.has(fromPath)) throw new DraftRefusal(say().k21(fromPath))
      const held = this.#restored(row, state).held.find((file) => file.path === path || file.path === fromPath)
      if (held) throw new DraftRefusal(heldReason(held))
      let record: MaterialRecord
      let hashes: string[] = []
      if (input.text !== undefined || input.edits !== undefined) {
        let text: string
        if (input.text !== undefined) {
          if (typeof input.text !== 'string') throw new DraftRefusal(say().k20)
          text = input.text
          const reference = state.originals.get(fromPath ?? path)
          if (!text.endsWith('\n') && (reference?.kind === 'text' || reference?.kind === 'markdown')) {
            const original = blobs.read(reference.blob)
            text += original ? (/\r?\n$/.exec(decodeText(original).text)?.[0] ?? '') : ''
          }
        } else {
          const baseFile = fromPath
            ? state.originals.get(fromPath)
            : (state.materials.get(path) ?? state.originals.get(path))
          if (!baseFile) throw new DraftRefusal(say().k19(path))
          if (baseFile.kind !== 'text' && baseFile.kind !== 'markdown') throw new DraftRefusal(say().k18(baseFile.path))
          const bytes = blobs.read(baseFile.blob)
          if (!bytes) throw new DraftRefusal(say().k17(baseFile.path))
          text = applyEdits(decodeText(bytes).text, input.edits ?? [])
        }
        const prose = state.originals.get(fromPath ?? path)
        if (prose?.kind === 'markdown') {
          const original = blobs.read(prose.blob)
          const added = original ? addedProse(decodeText(original).text, text) : null
          if (added)
            throw new DraftRefusal(say().k16(PROSE_ONLY_TECHNICAL(), path, added.line, added.text.trim().slice(0, 60)))
        }
        const bytes = Buffer.from(text, 'utf8')
        if (bytes.byteLength > CURATION_WRITE_BYTES_LIMIT)
          throw new DraftRefusal(say().k15(CURATION_WRITE_BYTES_LIMIT / 1_000_000))
        const stored = blobs.putBytes(bytes)
        hashes = [stored.hash]
        record = {
          path,
          blob: stored.hash,
          size: stored.size,
          kind: kindOf(path, readHead(blobs.file(stored.hash), 8192)),
        }
      } else if (fromPath) {
        const original = state.originals.get(fromPath) as MaterialRecord
        record = { ...original, path, kind: kindOf(path, readHead(blobs.file(original.blob), 8192)) }
      } else throw new DraftRefusal(say().k14)
      state.materials.set(path, record)
      if (fromPath) state.sources[path] = fromPath
      else delete state.sources[path]
      state.reasons[`${MATERIAL_KEY}${path}`] = reason
      const entry = entriesOf(state).find((item) => item.path === path) ?? null
      return {
        entry,
        hashes,
        ...(entry ? {} : { note: say().k13 }),
      }
    })
  }

  remove(id: string, input: { path: string; reason: string }): DraftWrite {
    const reason = input.reason?.trim() ?? ''
    if (!reason) return { ok: false, error: REASON_NEEDED() }
    if (reason.length > CURATION_REASON_LIMIT) return { ok: false, error: say().k12(CURATION_REASON_LIMIT) }
    const target = (input.path ?? '').trim().replace(/^\/+/, '')
    const dir = target.replace(/\/+$/, '')
    if (!dir) return { ok: false, error: say().k11 }
    return this.#edit(id, (row, state) => {
      const matched = [...state.materials.keys()].filter((path) => path === dir || path.startsWith(`${dir}/`))
      if (!matched.length) throw new DraftRefusal(say().k10(target))
      const held = this.#restored(row, state).held.filter((file) => matched.includes(file.path))
      const picked = matched.filter((path) => !held.some((file) => file.path === path))
      if (!picked.length) throw new DraftRefusal(held.map(heldReason).join(say().k9))
      for (const path of picked) {
        const source = state.sources[path]
        state.materials.delete(path)
        delete state.sources[path]
        delete state.reasons[`${MATERIAL_KEY}${path}`]
        for (const original of [path, source])
          if (original && state.originals.has(original)) state.reasons[`${ORIGINAL_KEY}${original}`] = reason
      }
      return {
        entry: null,
        note: held.length
          ? say().k39(picked.length, held.map((file) => file.path).join(say().k8))
          : say().k7(picked.length),
      }
    })
  }

  async update(id: string, change: DraftUpdate): Promise<DraftWrite> {
    if (change.name !== undefined) {
      const problem = nameProblem(change.name, this.#row(id)?.name)
      if (problem) return { ok: false, error: problem }
    }
    if (change.sections) {
      const problem = sectionsProblem(change.sections)
      if (problem) return { ok: false, error: problem }
    }
    if (change.examples) {
      const problem = examplesProblem(change.examples)
      if (problem) return { ok: false, error: problem }
    }
    let cover: { hash: string; type: string } | null | undefined
    if (change.cover !== undefined) {
      if (change.cover === null) cover = null
      else {
        const file = this.file(id, 'materials', change.cover.trim().replace(/^\/+/, ''))
        if (file?.kind !== 'image') return { ok: false, error: say().k6(change.cover) }
        const bytes = this.#library.blobs.read(file.blob)
        const type = bytes ? coverTypeOf(bytes) : null
        if (type && file.size <= STYLE_COVER_BYTES_LIMIT) cover = { hash: file.blob, type }
        else {
          const converted = await this.#media.coverFrom(file.blob, 'image')
          if (!converted) return { ok: false, error: say().k5(file.path) }
          cover = { hash: this.#library.blobs.putBytes(converted).hash, type: 'image/jpeg' }
        }
      }
    }
    let released: string[] = []
    try {
      transaction(this.#db, () => {
        const row = this.#row(id)
        if (!row) throw new DraftRefusal(NO_DRAFT())
        const sections = parse<Record<string, string>>(row.sections, {})
        for (const [key, text] of Object.entries(change.sections ?? {})) {
          if (text.trim()) sections[key] = text.trim()
          else delete sections[key]
        }
        const examples = parse<ExampleRecord[]>(row.examples, [])
        for (const edit of change.examples ?? []) {
          const example = examples.find((item) => item.id === edit.id)
          if (!example) throw new DraftRefusal(say().k4(edit.id))
          if (edit.caption !== undefined) example.caption = edit.caption.trim().slice(0, CAPTION_LIMIT)
          if (edit.section !== undefined) example.section = edit.section
        }
        if (cover !== undefined && row.cover && row.cover !== cover?.hash) released = [row.cover]
        this.#db
          .prepare(
            'UPDATE drafts SET name = ?, sections = ?, examples = ?, cover = ?, cover_type = ?, updated_at = ? WHERE style_id = ?',
          )
          .run(
            change.name?.trim() ?? row.name,
            JSON.stringify(sections),
            JSON.stringify(examples),
            cover === undefined ? row.cover : (cover?.hash ?? null),
            cover === undefined ? row.cover_type : (cover?.type ?? null),
            this.#now(),
            id,
          )
      })
    } catch (error) {
      if (cover) this.#library.sweep([cover.hash])
      if (error instanceof DraftRefusal) return { ok: false, error: error.message }
      throw error
    }
    this.#library.sweep(released)
    this.#library.changed()
    return { ok: true, entry: null, detail: this.detail(id) as DraftDetail }
  }

  finish(id: string, dropped: readonly { path: string; why: string }[] = []): DraftFinish {
    const row = this.#row(id)
    if (!row) return { ok: false, error: NO_DRAFT() }
    const state = this.#state(row)
    const entries = entriesOf(state)
    const unexplained = entries.filter((entry) => !entry.reason.trim())
    if (unexplained.length)
      return {
        ok: false,
        error: say().k38(unexplained.map(entryLabel).join(say().k3)),
      }
    const sections = parse<Record<string, string>>(row.sections, {})
    if (!sections[STYLE_OVERVIEW]?.trim() || !sections[STYLE_LOOK]?.trim()) return { ok: false, error: USAGE_NEEDED() }
    const why = new Map(dropped.map((item) => [item.path.trim().replace(/^\/+/, ''), item.why.trim()]))
    const examples = parse<ExampleRecord[]>(row.examples, [])
    const materials = [...state.materials.values()]
    const originals = [...state.originals.values()]
    const blobs = [...materials, ...originals].map((file) => file.blob)
    let result: StyleResult
    let record: CurationRecord
    const merged: string[] = []
    if (row.kind === 'import') {
      record = recordFrom(entries, null, null)
      result = this.#library.add(
        {
          id,
          name: row.name,
          brand: false,
          sections,
          cover: row.cover && row.cover_type ? { hash: row.cover, type: row.cover_type } : null,
          materials: materials.map((file) => ({ path: file.path, hash: file.blob, size: file.size, kind: file.kind })),
          examples,
          originals: originals.map((file) => ({ path: file.path, hash: file.blob, size: file.size, kind: file.kind })),
          curation: record,
        },
        { by: 'assistant', action: 'curate' },
      )
    } else {
      const restored = this.#restored(row, state)
      record = markRestored(recordFrom(entries, this.#library.record(id), row.base, why), restored.changed)
      record.restored = nextRestored(restored, entries, state.originals)
      const base = parse<BaseHead | null>(row.base_head, null)
      result = this.#library.applyCuration(id, {
        materials,
        originals,
        curation: record,
        head: (current) => {
          const head = mergeHead(
            base,
            {
              name: row.name,
              cover: row.cover,
              coverType: row.cover_type,
              sections,
              examples,
            },
            current,
            materials,
          )
          merged.push(...head.merged)
          return head.head
        },
      })
    }
    if (!result.ok) return { ok: false, error: result.error }
    this.#drop(id, row, blobs)
    return { ok: true, style: this.#library.detail(id) ?? result.style, record, merged }
  }

  abandon(id: string) {
    const row = this.#row(id)
    if (!row) return false
    const blobs = [...filesOf(this.#db, id, 'originals'), ...filesOf(this.#db, id, 'materials')].map(
      (file) => file.blob,
    )
    this.#drop(id, row, blobs)
    return true
  }

  #drop(id: string, row: DraftRow, blobs: readonly string[]) {
    transaction(this.#db, () => {
      this.#db.prepare('DELETE FROM draft_files WHERE style_id = ?').run(id)
      this.#db.prepare('DELETE FROM drafts WHERE style_id = ?').run(id)
    })
    this.#library.sweep([...blobs, ...(row.cover ? [row.cover] : [])])
    this.#library.changed()
  }
}

export function applyEdits(text: string, edits: readonly { find: string; replace: string }[]) {
  let next = text
  for (const [index, edit] of edits.entries()) {
    if (!edit || typeof edit.find !== 'string' || typeof edit.replace !== 'string' || !edit.find)
      throw new DraftRefusal(say().k2(index + 1))
    const at = next.indexOf(edit.find)
    if (at < 0) throw new DraftRefusal(say().k1(index + 1))
    if (next.indexOf(edit.find, at + 1) >= 0) throw new DraftRefusal(say().k0(index + 1))
    next = next.slice(0, at) + edit.replace + next.slice(at + edit.find.length)
  }
  return next
}

function sameExampleMeta(a: ExampleRecord | undefined, b: ExampleRecord | undefined) {
  return a?.caption === b?.caption && a?.section === b?.section && a?.counter === b?.counter
}

export function mergeHead(
  base: BaseHead | null,
  draft: BaseHead,
  current: Snapshot,
  materials: readonly MaterialRecord[],
): { head: CuratedHead; merged: string[] } {
  if (!base) return { head: { ...draft }, merged: [] }
  const merged: string[] = []
  const name = draft.name !== base.name ? draft.name : current.name
  const coverChanged = draft.cover !== base.cover
  const sections: Record<string, string> = {}
  const keys = new Set([
    ...Object.keys(base.sections),
    ...Object.keys(draft.sections),
    ...Object.keys(current.sections),
  ])
  for (const key of keys) {
    const mine = draft.sections[key] ?? ''
    const was = base.sections[key] ?? ''
    const now = current.sections[key] ?? ''
    if (mine !== was && now !== was && mine !== now) merged.push(key)
    const text = mine !== was ? mine : now
    if (text.trim()) sections[key] = text
  }
  const baseById = new Map(base.examples.map((example) => [example.id, example]))
  const currentById = new Map(current.examples.map((example) => [example.id, example]))
  const draftIds = new Set(draft.examples.map((example) => example.id))
  const examples = draft.examples.map((example) => {
    const was = baseById.get(example.id)
    const now = currentById.get(example.id)
    if (!was || !now || !sameExampleMeta(example, was) || sameExampleMeta(now, was)) return example
    return { ...example, caption: now.caption, section: now.section, counter: now.counter }
  })
  for (const example of current.examples)
    if (example.source === 'added' && !baseById.has(example.id) && !draftIds.has(example.id))
      examples.push({ ...example, position: examples.length })
  return {
    head: {
      name,
      cover: coverChanged ? draft.cover : current.cover,
      coverType: coverChanged ? draft.coverType : current.coverType,
      sections,
      examples: followMaterials(
        examples.map((example, position) => ({ ...example, position })),
        materials,
      ),
    },
    merged,
  }
}
