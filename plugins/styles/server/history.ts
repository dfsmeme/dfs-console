import type {
  Author,
  CurationRecord,
  ExampleKind,
  ExampleSource,
  FileKind,
  MaterialChanges,
  MaterialFile,
  ProposalBrief,
  ProposalSource,
  StyleExample,
  VersionAction,
  VersionChanges,
  VersionDetail,
  VersionEntry,
} from '../shared/api.ts'
import type { Database } from './db.ts'

export interface ExampleRecord {
  id: string
  position: number
  kind: ExampleKind
  source: ExampleSource
  name: string
  blob: string
  size: number
  caption: string
  section: string | null
  counter: number
}

export interface MaterialRecord {
  path: string
  blob: string
  size: number
  kind: FileKind
}

export interface Snapshot {
  name: string
  brand: boolean
  cover: string | null
  coverType: string | null
  sections: Record<string, string>
  examples: ExampleRecord[]
  materials: number
  originals: number | null
  curation: CurationRecord
}

export const EMPTY_RECORD: CurationRecord = { entries: [], dropped: [], base: null, restored: [] }

export function recordOf(text: string | null | undefined): CurationRecord {
  if (!text) return EMPTY_RECORD
  const parsed = parseObject<Partial<CurationRecord>>(text, {})
  return {
    entries: Array.isArray(parsed.entries) ? parsed.entries : [],
    dropped: Array.isArray(parsed.dropped) ? parsed.dropped : [],
    base: typeof parsed.base === 'number' ? parsed.base : null,
    restored: Array.isArray(parsed.restored) ? parsed.restored : [],
  }
}

export function recordText(record: CurationRecord) {
  return record.entries.length || record.dropped.length || record.restored.length ? JSON.stringify(record) : null
}

export interface VersionRecord {
  at: number
  by: Author
  action: VersionAction
  source?: number | null
  proposal?: string | null
}

interface VersionRow {
  style_id: string
  version: number
  at: number
  by: Author
  action: VersionAction
  source: number | null
  changes: string
  name: string
  brand: number
  cover: string | null
  cover_type: string | null
  sections: string
  materials: number
  proposal: string | null
  originals: number | null
  curation: string | null
}

interface ProposalBriefRow {
  id: string
  kind: ProposalBrief['kind']
  reason: string
  sources: string
  project_name: string | null
  thread_title: string | null
}

function parseObject<T>(text: string, fallback: T): T {
  try {
    const value: unknown = JSON.parse(text)
    return value && typeof value === 'object' ? (value as T) : fallback
  } catch {
    return fallback
  }
}

export function exampleOf(row: ExampleRecord): StyleExample {
  return {
    id: row.id,
    kind: row.kind,
    source: row.source,
    name: row.name,
    size: row.size,
    caption: row.caption,
    section: row.section,
    counter: row.counter === 1,
  }
}

export function parseSources(text: string): ProposalSource[] {
  try {
    const value: unknown = JSON.parse(text)
    return Array.isArray(value) ? (value as ProposalSource[]) : []
  } catch {
    return []
  }
}

export class History {
  readonly #db: Database

  constructor(db: Database) {
    this.#db = db
  }

  #row(id: string, version: number) {
    return this.#db.prepare('SELECT * FROM versions WHERE style_id = ? AND version = ?').get(id, version) as
      | VersionRow
      | undefined
  }

  has(id: string) {
    return this.#db.prepare('SELECT 1 FROM versions WHERE style_id = ? LIMIT 1').get(id) !== undefined
  }

  latest(id: string) {
    const row = this.#db
      .prepare('SELECT version, materials FROM versions WHERE style_id = ? ORDER BY version DESC LIMIT 1')
      .get(id) as { version: number; materials: number } | undefined
    return row ?? null
  }

  head(id: string, materials: number): Snapshot {
    const style = this.#db
      .prepare('SELECT name, brand, cover, cover_type, originals, curation FROM styles WHERE id = ?')
      .get(id) as {
      name: string
      brand: number
      cover: string | null
      cover_type: string | null
      originals: number | null
      curation: string | null
    }
    const sections = this.#db
      .prepare('SELECT section, text FROM sections WHERE style_id = ? ORDER BY section')
      .all(id) as unknown as { section: string; text: string }[]
    return {
      name: style.name,
      brand: style.brand === 1,
      cover: style.cover,
      coverType: style.cover_type,
      sections: Object.fromEntries(sections.map((row) => [row.section, row.text])),
      examples: this.#db
        .prepare(
          'SELECT id, position, kind, source, name, blob, size, caption, section, counter FROM examples WHERE style_id = ? ORDER BY position, rowid',
        )
        .all(id) as unknown as ExampleRecord[],
      materials,
      originals: style.originals,
      curation: recordOf(style.curation),
    }
  }

  snapshot(id: string, version: number): Snapshot | null {
    const row = this.#row(id, version)
    if (!row) return null
    return {
      name: row.name,
      brand: row.brand === 1,
      cover: row.cover,
      coverType: row.cover_type,
      sections: parseObject<Record<string, string>>(row.sections, {}),
      examples: this.#db
        .prepare(
          'SELECT id, position, kind, source, name, blob, size, caption, section, counter FROM version_examples WHERE style_id = ? AND version = ? ORDER BY position, id',
        )
        .all(id, version) as unknown as ExampleRecord[],
      materials: row.materials,
      originals: row.originals,
      curation: recordOf(row.curation),
    }
  }

  write(id: string, version: number, record: VersionRecord, snapshot: Snapshot, changes: VersionChanges) {
    this.#db
      .prepare(
        'INSERT INTO versions (style_id, version, at, by, action, source, changes, name, brand, cover, cover_type, sections, materials, proposal, originals, curation) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        id,
        version,
        record.at,
        record.by,
        record.action,
        record.source ?? null,
        JSON.stringify(changes),
        snapshot.name,
        snapshot.brand ? 1 : 0,
        snapshot.cover,
        snapshot.coverType,
        JSON.stringify(snapshot.sections),
        snapshot.materials,
        record.proposal ?? null,
        snapshot.originals,
        recordText(snapshot.curation),
      )
    const example = this.#db.prepare(
      'INSERT INTO version_examples (style_id, version, id, position, kind, source, name, blob, size, caption, section, counter) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    for (const item of snapshot.examples)
      example.run(
        id,
        version,
        item.id,
        item.position,
        item.kind,
        item.source,
        item.name,
        item.blob,
        item.size,
        item.caption,
        item.section,
        item.counter,
      )
  }

  writeSet(id: string, since: number, files: readonly MaterialRecord[]) {
    const insert = this.#db.prepare(
      'INSERT INTO material_sets (style_id, since, path, blob, size, kind) VALUES (?, ?, ?, ?, ?, ?)',
    )
    for (const file of files) insert.run(id, since, file.path, file.blob, file.size, file.kind)
  }

  writeOriginals(id: string, since: number, files: readonly MaterialRecord[]) {
    const insert = this.#db.prepare(
      'INSERT OR IGNORE INTO original_sets (style_id, since, path, blob, size, kind) VALUES (?, ?, ?, ?, ?, ?)',
    )
    for (const file of files) insert.run(id, since, file.path, file.blob, file.size, file.kind)
  }

  originals(id: string, since: number | null): MaterialRecord[] {
    if (since === null) return []
    return this.#db
      .prepare('SELECT path, blob, size, kind FROM original_sets WHERE style_id = ? AND since = ? ORDER BY path')
      .all(id, since) as unknown as MaterialRecord[]
  }

  originalFile(id: string, since: number | null, path: string): MaterialRecord | null {
    if (since === null) return null
    const row = this.#db
      .prepare('SELECT path, blob, size, kind FROM original_sets WHERE style_id = ? AND since = ? AND path = ?')
      .get(id, since, path) as MaterialRecord | undefined
    return row ?? null
  }

  originalTotals(id: string, since: number | null) {
    if (since === null) return { files: 0, bytes: 0 }
    return this.#db
      .prepare(
        'SELECT COUNT(*) AS files, COALESCE(SUM(size), 0) AS bytes FROM original_sets WHERE style_id = ? AND since = ?',
      )
      .get(id, since) as { files: number; bytes: number }
  }

  fillOriginals() {
    const versions = this.#db
      .prepare('SELECT style_id, version, materials FROM versions WHERE originals IS NULL')
      .all() as unknown as { style_id: string; version: number; materials: number }[]
    const copy = this.#db.prepare(
      'INSERT OR IGNORE INTO original_sets (style_id, since, path, blob, size, kind) SELECT style_id, since, path, blob, size, kind FROM material_sets WHERE style_id = ? AND since = ?',
    )
    const mark = this.#db.prepare('UPDATE versions SET originals = ? WHERE style_id = ? AND version = ?')
    for (const row of versions) {
      copy.run(row.style_id, row.materials)
      mark.run(row.materials, row.style_id, row.version)
    }
    const styles = this.#db.prepare('SELECT id, version FROM styles WHERE originals IS NULL').all() as unknown as {
      id: string
      version: number
    }[]
    for (const style of styles) {
      const latest = this.latest(style.id)
      if (latest) {
        this.#db.prepare('UPDATE styles SET originals = ? WHERE id = ?').run(latest.materials, style.id)
        continue
      }
      const files = this.#db
        .prepare('SELECT path, blob, size, kind FROM materials WHERE style_id = ?')
        .all(style.id) as unknown as MaterialRecord[]
      this.writeOriginals(style.id, style.version, files)
      this.#db.prepare('UPDATE styles SET originals = ? WHERE id = ?').run(style.version, style.id)
    }
    return { versions: versions.length, styles: styles.length }
  }

  set(id: string, since: number): MaterialRecord[] {
    return this.#db
      .prepare('SELECT path, blob, size, kind FROM material_sets WHERE style_id = ? AND since = ? ORDER BY path')
      .all(id, since) as unknown as MaterialRecord[]
  }

  setFile(id: string, since: number, path: string): MaterialRecord | null {
    const row = this.#db
      .prepare('SELECT path, blob, size, kind FROM material_sets WHERE style_id = ? AND since = ? AND path = ?')
      .get(id, since, path) as MaterialRecord | undefined
    return row ?? null
  }

  sync(row: { id: string; version: number; updated_at: number }, files: readonly MaterialRecord[]) {
    const latest = this.latest(row.id)
    if (latest && latest.version >= row.version) return false
    const previous = latest ? this.snapshot(row.id, latest.version) : null
    const before = latest ? this.set(row.id, latest.materials) : null
    const same = before !== null && sameFiles(before, files)
    const materials = latest && same ? latest.materials : row.version
    if (!same) this.writeSet(row.id, materials, files)
    const head = this.head(row.id, materials)
    const changes = previous ? changesBetween(previous, head, same ? null : compareFiles(before ?? [], files)) : {}
    this.write(row.id, row.version, { at: row.updated_at, by: 'owner', action: 'start' }, head, changes)
    return true
  }

  #proposalBrief(id: string | null): ProposalBrief | null {
    if (!id) return null
    const row = this.#db
      .prepare('SELECT id, kind, reason, sources, project_name, thread_title FROM proposals WHERE id = ?')
      .get(id) as ProposalBriefRow | undefined
    if (!row) return null
    return {
      id: row.id,
      kind: row.kind,
      reason: row.reason,
      sources: parseSources(row.sources),
      projectName: row.project_name,
      threadTitle: row.thread_title,
    }
  }

  entries(id: string): VersionEntry[] {
    const rows = this.#db
      .prepare(
        'SELECT version, at, by, action, source, changes, name, proposal FROM versions WHERE style_id = ? ORDER BY version DESC',
      )
      .all(id) as unknown as VersionRow[]
    return rows.map((row) => entryOf(row, this.#proposalBrief(row.proposal)))
  }

  detail(id: string, version: number): VersionDetail | null {
    const row = this.#row(id, version)
    const snapshot = this.snapshot(id, version)
    if (!row || !snapshot) return null
    const totals = this.#db
      .prepare(
        'SELECT COUNT(*) AS files, COALESCE(SUM(size), 0) AS bytes FROM material_sets WHERE style_id = ? AND since = ?',
      )
      .get(id, snapshot.materials) as { files: number; bytes: number }
    const originals = this.originalTotals(id, snapshot.originals)
    return {
      ...entryOf(row, this.#proposalBrief(row.proposal)),
      brand: snapshot.brand,
      cover: snapshot.cover !== null,
      sections: snapshot.sections,
      examples: snapshot.examples.map((example) => ({ ...exampleOf(example), file: example.blob })),
      materials: { files: totals.files, bytes: totals.bytes },
      originals: { files: originals.files, bytes: originals.bytes },
      curation: snapshot.curation,
    }
  }

  materialsChange(id: string): { from: number; to: number; before: number; after: number } | null {
    const rows = this.#db
      .prepare('SELECT version, materials FROM versions WHERE style_id = ? ORDER BY version DESC')
      .all(id) as unknown as { version: number; materials: number }[]
    const current = rows[0]
    if (!current) return null
    const at = rows.findIndex((row) => row.materials !== current.materials)
    const before = rows[at]
    const after = rows[at - 1]
    if (at < 0 || !before || !after) return null
    return { from: before.version, to: after.version, before: before.materials, after: current.materials }
  }

  isUsed(hash: string) {
    return (
      this.#db
        .prepare(
          'SELECT 1 FROM versions WHERE cover = ? UNION ALL SELECT 1 FROM version_examples WHERE blob = ? UNION ALL SELECT 1 FROM material_sets WHERE blob = ? UNION ALL SELECT 1 FROM proposals WHERE blob = ? UNION ALL SELECT 1 FROM original_sets WHERE blob = ? UNION ALL SELECT 1 FROM draft_files WHERE blob = ? UNION ALL SELECT 1 FROM drafts WHERE cover = ? LIMIT 1',
        )
        .get(hash, hash, hash, hash, hash, hash, hash) !== undefined
    )
  }
}

function entryOf(row: VersionRow, proposal: ProposalBrief | null): VersionEntry {
  return {
    version: row.version,
    at: row.at,
    by: row.by,
    action: row.action,
    source: row.source,
    changes: parseObject<VersionChanges>(row.changes, {}),
    name: row.name,
    proposal,
  }
}

export function fileOf(record: MaterialRecord): MaterialFile {
  return { path: record.path, size: record.size, kind: record.kind }
}

export function compareFiles(before: readonly MaterialRecord[], after: readonly MaterialRecord[]): MaterialChanges {
  const old = new Map(before.map((file) => [file.path, file]))
  const next = new Map(after.map((file) => [file.path, file]))
  return {
    added: after.filter((file) => !old.has(file.path)).map(fileOf),
    removed: before.filter((file) => !next.has(file.path)).map(fileOf),
    changed: after.filter((file) => old.has(file.path) && old.get(file.path)?.blob !== file.blob).map(fileOf),
  }
}

export function sameFiles(before: readonly MaterialRecord[], after: readonly MaterialRecord[]) {
  const changes = compareFiles(before, after)
  return !changes.added.length && !changes.removed.length && !changes.changed.length
}

function sameExample(a: ExampleRecord, b: ExampleRecord) {
  return (
    a.blob === b.blob &&
    a.name === b.name &&
    a.caption === b.caption &&
    a.section === b.section &&
    a.counter === b.counter &&
    a.position === b.position
  )
}

export function changesBetween(
  before: Snapshot,
  after: Snapshot,
  materials: MaterialChanges | null,
  originals: MaterialChanges | null = null,
): VersionChanges {
  const changes: VersionChanges = {}
  if (before.name !== after.name) changes.name = { from: before.name, to: after.name }
  if (before.brand !== after.brand) changes.brand = after.brand
  if (before.cover !== after.cover)
    changes.cover = before.cover === null ? 'added' : after.cover === null ? 'removed' : 'replaced'
  const keys = [...new Set([...Object.keys(before.sections), ...Object.keys(after.sections)])].sort()
  const sections = keys.filter((key) => (before.sections[key] ?? '') !== (after.sections[key] ?? ''))
  if (sections.length) changes.sections = sections
  const old = new Map(before.examples.map((example) => [example.id, example]))
  const next = new Map(after.examples.map((example) => [example.id, example]))
  const examples = {
    added: after.examples.filter((example) => !old.has(example.id)).map((example) => example.name),
    removed: before.examples.filter((example) => !next.has(example.id)).map((example) => example.name),
    edited: after.examples
      .filter((example) => {
        const was = old.get(example.id)
        return was !== undefined && !sameExample(was, example)
      })
      .map((example) => example.name),
  }
  if (examples.added.length || examples.removed.length || examples.edited.length) changes.examples = examples
  if (materials && (materials.added.length || materials.removed.length || materials.changed.length))
    changes.materials = {
      added: materials.added.length,
      removed: materials.removed.length,
      changed: materials.changed.length,
    }
  if (originals && (originals.added.length || originals.removed.length || originals.changed.length))
    changes.originals = {
      added: originals.added.length,
      removed: originals.removed.length,
      changed: originals.changed.length,
    }
  if (JSON.stringify(before.curation) !== JSON.stringify(after.curation)) changes.curation = true
  return changes
}

export function isEmptyChange(changes: VersionChanges) {
  return Object.keys(changes).length === 0
}
