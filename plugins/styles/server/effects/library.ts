import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { copyOf, EFFECT_ID_PATTERN, listSeparator, newEffectId } from '@dfs/contracts'
import {
  EFFECT_DESCRIPTION_LIMIT,
  EFFECT_DURATION_DEFAULT,
  EFFECT_DURATION_MAX,
  EFFECT_DURATION_MIN,
  EFFECT_FILES_BYTES_LIMIT,
  EFFECT_FILES_LIMIT,
  EFFECT_NAME_LIMIT,
  EFFECT_UNBUILDABLE_LIMIT,
  type EffectAction,
  type EffectAuthor,
  type EffectBrief,
  type EffectChange,
  type EffectDetail,
  type EffectDraftBrief,
  type EffectDraftDetail,
  type EffectFile,
  type EffectOrigin,
  type EffectState,
  type EffectsResponse,
  type EffectThread,
  type EffectVersionInfo,
  effectSummary,
} from '../../shared/effects.ts'
import type { Blobs } from '../blobs.ts'
import { effectsLibraryCopy } from '../copy/effects/library.ts'
import { cleanEntryPath } from '../zip.ts'

export const EFFECTS_DB_FILE = 'effect-library.db'
export const NO_EFFECT = (): string => copyOf(effectsLibraryCopy).noEffect
export const NO_EFFECT_DRAFT = (): string => copyOf(effectsLibraryCopy).notCurating
export const EFFECT_DELETED = (): string => copyOf(effectsLibraryCopy).deleted
export const EFFECT_STALE = (): string => copyOf(effectsLibraryCopy).changedElsewhere
export const NO_DESCRIPTION = (): string => copyOf(effectsLibraryCopy).noDescription
export const NO_ENTRY = (): string => copyOf(effectsLibraryCopy).noCode
export const ALREADY_REVISING = (): string => copyOf(effectsLibraryCopy).busy
export const FILE_EXTENSIONS = [
  'js',
  'mjs',
  'css',
  'json',
  'glsl',
  'frag',
  'vert',
  'wgsl',
  'svg',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'avif',
  'woff',
  'woff2',
  'ttf',
  'otf',
  'mp4',
  'webm',
  'wav',
  'mp3',
  'txt',
  'md',
]

const SCHEMA = `
CREATE TABLE IF NOT EXISTS effects (
  id TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  state TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE TABLE IF NOT EXISTS effect_versions (
  effect_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  at INTEGER NOT NULL,
  by TEXT NOT NULL,
  action TEXT NOT NULL,
  changes TEXT NOT NULL,
  state TEXT NOT NULL,
  PRIMARY KEY (effect_id, version)
);
CREATE TABLE IF NOT EXISTS effect_drafts (
  effect_id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  base INTEGER,
  state TEXT NOT NULL,
  thread TEXT,
  frames INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
`

interface EffectRow {
  id: string
  version: number
  state: string
  created_at: number
  updated_at: number
  deleted_at: number | null
}

interface DraftRow {
  effect_id: string
  kind: 'new' | 'revise'
  base: number | null
  state: string
  thread: string | null
  frames: number
  created_at: number
  updated_at: number
}

interface VersionRow {
  effect_id: string
  version: number
  at: number
  by: EffectAuthor
  action: EffectAction
  changes: string
  state: string
}

export type Done<T> = { ok: true; value: T } | { ok: false; error: string; current?: EffectDetail }

export function openEffectsDatabase(file: string) {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true })
  const db = new DatabaseSync(file, { timeout: 5000 })
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL')
  db.exec(SCHEMA)
  return db
}

function transaction<T>(db: DatabaseSync, run: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = run()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function emptyState(name: string, origin: EffectOrigin): EffectState {
  return {
    name,
    description: '',
    duration: EFFECT_DURATION_DEFAULT,
    unbuildable: null,
    links: [],
    origin,
    originals: [],
    files: [],
    demo: null,
    cover: null,
  }
}

function parseState(text: string): EffectState {
  return JSON.parse(text) as EffectState
}

export function effectFilePathProblem(raw: string): { ok: true; path: string } | { ok: false; error: string } {
  const cleaned = cleanEntryPath(raw.trim().replace(/^\.?\/+/, ''))
  if (!cleaned.ok || cleaned.directory) return { ok: false, error: copyOf(effectsLibraryCopy).badPath(raw) }
  const name = cleaned.path
  if (name.split('/').some((part) => part.startsWith('.')))
    return { ok: false, error: copyOf(effectsLibraryCopy).dotPath(name) }
  const dot = name.lastIndexOf('.')
  const extension = dot < 0 ? '' : name.slice(dot + 1).toLowerCase()
  if (!FILE_EXTENSIONS.includes(extension))
    return { ok: false, error: copyOf(effectsLibraryCopy).badExtension(FILE_EXTENSIONS.join(listSeparator()), name) }
  return { ok: true, path: name }
}

function fileMap(files: readonly EffectFile[]) {
  return new Map(files.map((file) => [file.path, file.hash]))
}

export function changesBetween(before: EffectState, after: EffectState): EffectChange {
  const changes: EffectChange = {}
  if (before.name !== after.name) changes.name = { from: before.name, to: after.name }
  if (before.description !== after.description) changes.description = true
  if (before.duration !== after.duration) changes.duration = { from: before.duration, to: after.duration }
  if (before.unbuildable !== after.unbuildable) changes.unbuildable = true
  const old = fileMap(before.files)
  const next = fileMap(after.files)
  const added = [...next.keys()].filter((key) => !old.has(key))
  const removed = [...old.keys()].filter((key) => !next.has(key))
  const changed = [...next.keys()].filter((key) => old.has(key) && old.get(key) !== next.get(key))
  if (added.length || removed.length || changed.length) changes.files = { added, removed, changed }
  const oldOriginals = fileMap(before.originals)
  const newOriginals = fileMap(after.originals)
  const addedOriginals = [...newOriginals.keys()].filter((key) => !oldOriginals.has(key))
  const removedOriginals = [...oldOriginals.keys()].filter((key) => !newOriginals.has(key))
  if (addedOriginals.length || removedOriginals.length)
    changes.originals = { added: addedOriginals, removed: removedOriginals }
  if (before.demo?.hash !== after.demo?.hash || before.cover?.hash !== after.cover?.hash) changes.demo = true
  return changes
}

function isEmpty(changes: EffectChange) {
  return Object.keys(changes).length === 0
}

function hashesOf(state: EffectState) {
  return [
    ...state.files.map((file) => file.hash),
    ...state.originals.map((file) => file.hash),
    ...(state.demo ? [state.demo.hash] : []),
    ...(state.cover ? [state.cover.hash] : []),
  ]
}

export interface EffectLibraryOptions {
  db: DatabaseSync
  blobs: Blobs
  now?: () => number
}

export class EffectLibrary {
  readonly #db: DatabaseSync
  readonly blobs: Blobs
  readonly #now: () => number
  readonly #listeners = new Set<() => void>()
  readonly #removedListeners = new Set<(id: string) => void>()
  #revision = 0

  constructor(options: EffectLibraryOptions) {
    this.#db = options.db
    this.blobs = options.blobs
    this.#now = options.now ?? Date.now
  }

  get revision() {
    return this.#revision
  }

  onChange(listener: () => void) {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  onRemoved(listener: (id: string) => void) {
    this.#removedListeners.add(listener)
  }

  #changed() {
    this.#revision++
    for (const listener of this.#listeners) listener()
  }

  #row(id: string) {
    return (this.#db.prepare('SELECT * FROM effects WHERE id = ?').get(id) as unknown as EffectRow | undefined) ?? null
  }

  #draftRow(id: string) {
    return (
      (this.#db.prepare('SELECT * FROM effect_drafts WHERE effect_id = ?').get(id) as unknown as
        | DraftRow
        | undefined) ?? null
    )
  }

  #draftBrief(row: DraftRow): EffectDraftBrief {
    const state = parseState(row.state)
    return {
      id: row.effect_id,
      kind: row.kind,
      name: state.name,
      base: row.base,
      thread: row.thread ? (JSON.parse(row.thread) as EffectThread) : null,
      cover: state.cover !== null,
      updatedAt: row.updated_at,
    }
  }

  #brief(row: EffectRow): EffectBrief {
    const state = parseState(row.state)
    return {
      id: row.id,
      name: state.name,
      summary: effectSummary(state.description),
      cover: state.cover !== null,
      demo: state.demo !== null,
      unbuildable: state.unbuildable !== null,
      version: row.version,
      updatedAt: row.updated_at,
      revising: this.#draftRow(row.id) !== null,
    }
  }

  #detail(row: EffectRow): EffectDetail {
    const draft = this.#draftRow(row.id)
    return {
      id: row.id,
      version: row.version,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      deleted: row.deleted_at !== null,
      state: parseState(row.state),
      revising: draft ? this.#draftBrief(draft) : null,
    }
  }

  list(): EffectsResponse {
    const rows = this.#db
      .prepare('SELECT * FROM effects WHERE deleted_at IS NULL ORDER BY updated_at DESC')
      .all() as unknown as EffectRow[]
    const drafts = this.#db
      .prepare('SELECT * FROM effect_drafts ORDER BY created_at DESC')
      .all() as unknown as DraftRow[]
    return { effects: rows.map((row) => this.#brief(row)), drafts: drafts.map((row) => this.#draftBrief(row)) }
  }

  has(id: string) {
    return this.#row(id) !== null
  }

  get(id: string): EffectDetail | null {
    const row = this.#row(id)
    return row ? this.#detail(row) : null
  }

  versions(id: string): EffectVersionInfo[] {
    const rows = this.#db
      .prepare('SELECT * FROM effect_versions WHERE effect_id = ? ORDER BY version DESC')
      .all(id) as unknown as VersionRow[]
    return rows.map((row) => ({
      version: row.version,
      at: row.at,
      by: row.by,
      action: row.action,
      changes: JSON.parse(row.changes) as EffectChange,
    }))
  }

  version(id: string, version: number): { info: EffectVersionInfo; state: EffectState } | null {
    const row = this.#db
      .prepare('SELECT * FROM effect_versions WHERE effect_id = ? AND version = ?')
      .get(id, version) as unknown as VersionRow | undefined
    if (!row) return null
    return {
      info: {
        version: row.version,
        at: row.at,
        by: row.by,
        action: row.action,
        changes: JSON.parse(row.changes) as EffectChange,
      },
      state: parseState(row.state),
    }
  }

  hasDraft(id: string) {
    return this.#draftRow(id) !== null
  }

  draft(id: string): EffectDraftDetail | null {
    const row = this.#draftRow(id)
    return row ? { ...this.#draftBrief(row), state: parseState(row.state), frames: row.frames } : null
  }

  startNew(state: EffectState): string {
    const id = newEffectId(this.#now())
    const at = this.#now()
    this.#db
      .prepare(
        'INSERT INTO effect_drafts (effect_id, kind, base, state, thread, frames, created_at, updated_at) VALUES (?, ?, NULL, ?, NULL, 0, ?, ?)',
      )
      .run(id, 'new', JSON.stringify(state), at, at)
    this.#changed()
    return id
  }

  startRevise(id: string): Done<EffectDraftDetail> {
    const row = this.#row(id)
    if (!row) return { ok: false, error: NO_EFFECT() }
    if (row.deleted_at !== null) return { ok: false, error: EFFECT_DELETED() }
    if (this.#draftRow(id)) return { ok: false, error: ALREADY_REVISING() }
    const at = this.#now()
    this.#db
      .prepare(
        'INSERT INTO effect_drafts (effect_id, kind, base, state, thread, frames, created_at, updated_at) VALUES (?, ?, ?, ?, NULL, 0, ?, ?)',
      )
      .run(id, 'revise', row.version, row.state, at, at)
    this.#changed()
    return { ok: true, value: this.draft(id) as EffectDraftDetail }
  }

  #writeDraft(
    id: string,
    change: (state: EffectState) => EffectState | string,
    frames?: number,
  ): Done<EffectDraftDetail> {
    const row = this.#draftRow(id)
    if (!row) return { ok: false, error: NO_EFFECT_DRAFT() }
    const before = parseState(row.state)
    const next = change(structuredClone(before))
    if (typeof next === 'string') return { ok: false, error: next }
    this.#db
      .prepare('UPDATE effect_drafts SET state = ?, frames = ?, updated_at = ? WHERE effect_id = ?')
      .run(JSON.stringify(next), frames ?? row.frames, this.#now(), id)
    this.sweep(hashesOf(before))
    this.#changed()
    return { ok: true, value: this.draft(id) as EffectDraftDetail }
  }

  writeFile(id: string, file: EffectFile): Done<EffectDraftDetail> {
    const result = this.#writeDraft(id, (state) => {
      const rest = state.files.filter((item) => item.path !== file.path)
      const clash = rest.find((item) => item.path.toLowerCase() === file.path.toLowerCase())
      if (clash) return copyOf(effectsLibraryCopy).caseClash(clash.path)
      if (rest.length + 1 > EFFECT_FILES_LIMIT) return copyOf(effectsLibraryCopy).tooManyFiles(EFFECT_FILES_LIMIT)
      const bytes = rest.reduce((sum, item) => sum + item.size, file.size)
      if (bytes > EFFECT_FILES_BYTES_LIMIT)
        return copyOf(effectsLibraryCopy).tooLarge(EFFECT_FILES_BYTES_LIMIT / 1_000_000)
      return { ...state, files: [...rest, file].sort((a, b) => (a.path < b.path ? -1 : 1)) }
    })
    if (!result.ok) this.sweep([file.hash])
    return result
  }

  replaceOriginals(id: string, originals: EffectFile[]): Done<EffectDraftDetail> {
    return this.#writeDraft(id, (state) => ({ ...state, originals }))
  }

  removeFile(id: string, filePath: string): Done<EffectDraftDetail> {
    return this.#writeDraft(id, (state) => {
      const dir = filePath.replace(/\/+$/, '')
      const kept = state.files.filter((file) => file.path !== dir && !file.path.startsWith(`${dir}/`))
      if (kept.length === state.files.length) return copyOf(effectsLibraryCopy).noFile(filePath)
      return { ...state, files: kept }
    })
  }

  updateDraft(
    id: string,
    change: { name?: string; description?: string; duration?: number; unbuildable?: string | null },
  ): Done<EffectDraftDetail> {
    return this.#writeDraft(id, (state) => {
      const next = { ...state }
      if (change.name !== undefined) {
        const name = change.name.trim()
        if (!name || name.length > EFFECT_NAME_LIMIT) return copyOf(effectsLibraryCopy).nameLength(EFFECT_NAME_LIMIT)
        next.name = name
      }
      if (change.description !== undefined) {
        if (change.description.length > EFFECT_DESCRIPTION_LIMIT)
          return copyOf(effectsLibraryCopy).descriptionLength(EFFECT_DESCRIPTION_LIMIT)
        next.description = change.description.trim()
      }
      if (change.duration !== undefined) {
        const duration = Math.round(change.duration * 10) / 10
        if (!(duration >= EFFECT_DURATION_MIN && duration <= EFFECT_DURATION_MAX))
          return copyOf(effectsLibraryCopy).durationRange(EFFECT_DURATION_MIN, EFFECT_DURATION_MAX)
        next.duration = duration
      }
      if (change.unbuildable !== undefined) {
        const reason = change.unbuildable?.trim() ?? ''
        if (reason.length > EFFECT_UNBUILDABLE_LIMIT)
          return copyOf(effectsLibraryCopy).unbuildableLength(EFFECT_UNBUILDABLE_LIMIT)
        next.unbuildable = reason || null
      }
      return next
    })
  }

  noteFrames(id: string) {
    const row = this.#draftRow(id)
    if (!row) return
    this.#db.prepare('UPDATE effect_drafts SET frames = frames + 1 WHERE effect_id = ?').run(id)
  }

  setThread(id: string, thread: EffectThread) {
    const row = this.#draftRow(id)
    if (!row) return false
    this.#db
      .prepare('UPDATE effect_drafts SET thread = ?, updated_at = ? WHERE effect_id = ?')
      .run(JSON.stringify(thread), this.#now(), id)
    this.#changed()
    return true
  }

  discard(id: string) {
    const row = this.#draftRow(id)
    if (!row) return false
    this.#db.prepare('DELETE FROM effect_drafts WHERE effect_id = ?').run(id)
    this.sweep(hashesOf(parseState(row.state)))
    this.#changed()
    return true
  }

  finishProblem(state: EffectState) {
    if (!state.description.trim()) return NO_DESCRIPTION()
    if (!state.unbuildable && !state.files.some((file) => file.path === 'effect.js')) return NO_ENTRY()
    return null
  }

  finish(
    id: string,
    media: { demo: EffectState['demo']; cover: EffectState['cover'] },
    by: EffectAuthor = 'assistant',
  ): Done<EffectDetail> {
    const row = this.#draftRow(id)
    if (!row) return { ok: false, error: NO_EFFECT_DRAFT() }
    const draft = parseState(row.state)
    const problem = this.finishProblem(draft)
    if (problem) {
      this.sweep([...(media.demo ? [media.demo.hash] : []), ...(media.cover ? [media.cover.hash] : [])])
      return { ok: false, error: problem }
    }
    const state: EffectState = { ...draft, ...media }
    let released: string[] = []
    transaction(this.#db, () => {
      const current = this.#row(id)
      const at = this.#now()
      if (!current) {
        this.#db
          .prepare(
            'INSERT INTO effects (id, version, state, created_at, updated_at, deleted_at) VALUES (?, 1, ?, ?, ?, NULL)',
          )
          .run(id, JSON.stringify(state), at, at)
        this.#insertVersion(id, 1, at, by, 'create', {}, state)
      } else {
        const before = parseState(current.state)
        const changes = changesBetween(before, state)
        released = hashesOf(before)
        const version = current.version + 1
        this.#db
          .prepare('UPDATE effects SET version = ?, state = ?, updated_at = ? WHERE id = ?')
          .run(version, JSON.stringify(state), at, id)
        this.#insertVersion(id, version, at, by, 'revise', changes, state)
      }
      this.#db.prepare('DELETE FROM effect_drafts WHERE effect_id = ?').run(id)
    })
    this.sweep([...released, ...hashesOf(draft)])
    this.#changed()
    return { ok: true, value: this.get(id) as EffectDetail }
  }

  #insertVersion(
    id: string,
    version: number,
    at: number,
    by: EffectAuthor,
    action: EffectAction,
    changes: EffectChange,
    state: EffectState,
  ) {
    this.#db
      .prepare(
        'INSERT INTO effect_versions (effect_id, version, at, by, action, changes, state) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run(id, version, at, by, action, JSON.stringify(changes), JSON.stringify(state))
  }

  #change(
    id: string,
    version: number,
    action: EffectAction,
    write: (state: EffectState) => EffectState | string,
    extra: EffectChange = {},
  ): Done<EffectDetail> {
    const row = this.#row(id)
    if (!row) return { ok: false, error: NO_EFFECT() }
    if (row.deleted_at !== null) return { ok: false, error: EFFECT_DELETED() }
    if (row.version !== version) return { ok: false, error: EFFECT_STALE(), current: this.#detail(row) }
    const before = parseState(row.state)
    const after = write(structuredClone(before))
    if (typeof after === 'string') return { ok: false, error: after }
    const changes = { ...changesBetween(before, after), ...extra }
    if (isEmpty(changes) && action !== 'delete') return { ok: true, value: this.#detail(row) }
    const at = this.#now()
    transaction(this.#db, () => {
      this.#db
        .prepare('UPDATE effects SET version = ?, state = ?, updated_at = ? WHERE id = ?')
        .run(row.version + 1, JSON.stringify(after), at, id)
      if (action === 'delete') this.#db.prepare('UPDATE effects SET deleted_at = ? WHERE id = ?').run(at, id)
      this.#insertVersion(id, row.version + 1, at, 'owner', action, changes, after)
    })
    this.#changed()
    return { ok: true, value: this.get(id) as EffectDetail }
  }

  edit(id: string, change: { name?: string; description?: string }, version: number): Done<EffectDetail> {
    return this.#change(id, version, 'edit', (state) => {
      if (change.name !== undefined) {
        const name = change.name.trim()
        if (!name || name.length > EFFECT_NAME_LIMIT) return copyOf(effectsLibraryCopy).nameLength(EFFECT_NAME_LIMIT)
        state.name = name
      }
      if (change.description !== undefined) {
        if (!change.description.trim()) return copyOf(effectsLibraryCopy).emptyDescription
        if (change.description.length > EFFECT_DESCRIPTION_LIMIT)
          return copyOf(effectsLibraryCopy).descriptionLength(EFFECT_DESCRIPTION_LIMIT)
        state.description = change.description.trim()
      }
      return state
    })
  }

  restore(id: string, to: number, version: number): Done<EffectDetail> {
    const target = this.version(id, to)
    if (!target) return { ok: false, error: copyOf(effectsLibraryCopy).noVersion(to) }
    if (this.#draftRow(id)) return { ok: false, error: ALREADY_REVISING() }
    return this.#change(id, version, 'restore', () => structuredClone(target.state), { restoredFrom: to })
  }

  remove(id: string, version: number): Done<EffectDetail> {
    if (this.#draftRow(id)) return { ok: false, error: ALREADY_REVISING() }
    const result = this.#change(id, version, 'delete', (state) => state)
    if (result.ok) for (const listener of this.#removedListeners) listener(id)
    return result
  }

  #used(): Set<string> {
    const used = new Set<string>()
    const add = (text: string) => {
      for (const hash of hashesOf(parseState(text))) used.add(hash)
    }
    for (const row of this.#db.prepare('SELECT state FROM effects').all() as unknown as { state: string }[])
      add(row.state)
    for (const row of this.#db.prepare('SELECT state FROM effect_versions').all() as unknown as { state: string }[])
      add(row.state)
    for (const row of this.#db.prepare('SELECT state FROM effect_drafts').all() as unknown as { state: string }[])
      add(row.state)
    return used
  }

  sweep(hashes: Iterable<string>) {
    const wanted = [...new Set(hashes)]
    if (!wanted.length) return
    const used = this.#used()
    for (const hash of wanted) if (!used.has(hash)) this.blobs.drop(hash)
  }
}

export function isEffectId(id: string) {
  return EFFECT_ID_PATTERN.test(id)
}
