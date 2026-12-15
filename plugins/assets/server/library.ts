import { ASSET_NAME_LIMIT, type AssetId, AssetKind } from '@dfs/contracts'
import { Collections } from '@dfs/plugin-server/collections'
import type { AssetShow, LibraryFacets, MediaClass, MediaInfo } from '../shared/api.ts'
import { type AssetOrder, DEFAULT_ORDER } from '../shared/asset-sort.ts'
import { type Database, transaction } from './db.ts'
import { EMPTY_INFO } from './probe.ts'

export interface AssetRecord {
  id: AssetId
  hash: string
  name: string
  kind: AssetKind
  guessedKind: AssetKind
  fileKey: string
  ext: string
  mimeType: string
  media: MediaClass
  size: number
  duration: number | null
  width: number | null
  height: number | null
  info: MediaInfo
  projectId: string | null
  sourcePath: string | null
  folderPath: string | null
  uploadedAt: number
  updatedAt: number
}

export interface AssetFilter {
  project?: string | null
  kind?: AssetKind | null
  query?: string | null
  show?: AssetShow | null
  favorite?: boolean
  collection?: string | null
  among?: readonly string[] | null
  limit?: number
  order?: AssetOrder
}

export interface AssetUseRow {
  projectId: string
  path: string
}

export interface ProjectRef {
  assetId: string
  path: string
}

export interface RenderRow {
  projectId: string
  round: number
  composition: string
  note: string
  renderedAt: number
}

interface AssetRow {
  id: string
  hash: string
  name: string
  kind: string
  guessed_kind: string
  file_key: string
  ext: string
  mime_type: string
  media: string
  size: number
  duration: number | null
  width: number | null
  height: number | null
  info: string
  project_id: string | null
  source_path: string | null
  folder_path: string | null
  uploaded_at: number
  updated_at: number
}

export interface KeptAsset {
  record: AssetRecord
  usedBy: string[]
  broughtBy: string[]
}

export interface ProjectDeletionPlan {
  remove: AssetRecord[]
  keep: KeptAsset[]
}

export const LIST_LIMIT = 20_000

const NAME_ORDER = new Intl.Collator('zh', { numeric: true, sensitivity: 'accent' })

interface NameKey {
  id: string
  name: string
  uploaded_at: number
}

function newestFirst(a: NameKey, b: NameKey) {
  return b.uploaded_at - a.uploaded_at || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0)
}

function parseInfo(text: string): MediaInfo {
  try {
    return { ...EMPTY_INFO, ...(JSON.parse(text) as Partial<MediaInfo>) }
  } catch {
    return EMPTY_INFO
  }
}

function toRecord(row: AssetRow): AssetRecord {
  const kind = AssetKind.safeParse(row.kind)
  const guessed = AssetKind.safeParse(row.guessed_kind)
  return {
    id: row.id as AssetId,
    hash: row.hash,
    name: row.name,
    kind: kind.success ? kind.data : 'other',
    guessedKind: guessed.success ? guessed.data : 'other',
    fileKey: row.file_key,
    ext: row.ext,
    mimeType: row.mime_type,
    media: row.media as MediaClass,
    size: row.size,
    duration: row.duration,
    width: row.width,
    height: row.height,
    info: parseInfo(row.info),
    projectId: row.project_id,
    sourcePath: row.source_path,
    folderPath: row.folder_path,
    uploadedAt: row.uploaded_at,
    updatedAt: row.updated_at,
  }
}

function likePattern(query: string) {
  return `%${query.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`
}

const PROJECT_SCOPE = `(project_id = :project
  OR id IN (SELECT asset_id FROM asset_projects WHERE project_id = :project)
  OR id IN (SELECT asset_id FROM asset_refs WHERE project_id = :project))`

const FAVORITE = 'id IN (SELECT asset_id FROM asset_favorites)'
const LOOSE = 'id NOT IN (SELECT asset_id FROM collection_items)'

function filtered(filter: AssetFilter) {
  const clauses: string[] = []
  const params: Record<string, string | number> = {}
  if (filter.project) {
    clauses.push(PROJECT_SCOPE)
    params.project = filter.project
  }
  if (filter.kind) {
    clauses.push('kind = :kind')
    params.kind = filter.kind
  }
  const query = filter.query?.trim()
  if (query) {
    clauses.push("(name LIKE :query ESCAPE '\\' OR folder_path LIKE :query ESCAPE '\\')")
    params.query = likePattern(query)
  }
  if (filter.collection) {
    clauses.push('id IN (SELECT asset_id FROM collection_items WHERE collection_id = :collection)')
    params.collection = filter.collection
  } else if (filter.show === 'favorites') clauses.push(FAVORITE)
  else if (filter.show === 'loose') clauses.push(LOOSE)
  if (filter.favorite) clauses.push(FAVORITE)
  if (filter.among) {
    clauses.push('id IN (SELECT value FROM json_each(:among))')
    params.among = JSON.stringify(filter.among)
  }
  return { where: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params }
}

export function cleanName(name: string) {
  const text = name.replace(/[\r\n\t]+/g, ' ').trim()
  return text.slice(0, ASSET_NAME_LIMIT)
}

export class Library {
  readonly #db: Database
  readonly #now: () => number
  #revision = 0
  readonly #listeners = new Set<(revision: number) => void>()
  readonly collections: Collections
  #held = 0
  #waiting = false

  constructor(db: Database, now: () => number = Date.now) {
    this.#db = db
    this.#now = now
    this.collections = new Collections({
      db,
      tables: { favorites: 'asset_favorites', item: 'asset_id' },
      existing: (ids) => this.existing(ids),
      changed: () => this.#changed(),
      now,
    })
  }

  get revision() {
    return this.#revision
  }

  onChange(listener: (revision: number) => void) {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  async together<T>(run: () => Promise<T>): Promise<T> {
    this.#held += 1
    try {
      return await run()
    } finally {
      this.#held -= 1
      if (this.#held === 0 && this.#waiting) {
        this.#waiting = false
        this.#changed()
      }
    }
  }

  #changed() {
    if (this.#held > 0) {
      this.#waiting = true
      return
    }
    this.#revision += 1
    for (const listener of this.#listeners) listener(this.#revision)
  }

  insert(record: AssetRecord) {
    transaction(this.#db, () => {
      this.#db
        .prepare(
          `INSERT INTO assets (id, hash, name, kind, guessed_kind, file_key, ext, mime_type, media, size, duration, width, height, info, project_id, source_path, folder_path, uploaded_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          record.id,
          record.hash,
          record.name,
          record.kind,
          record.guessedKind,
          record.fileKey,
          record.ext,
          record.mimeType,
          record.media,
          record.size,
          record.duration,
          record.width,
          record.height,
          JSON.stringify(record.info),
          record.projectId,
          record.sourcePath,
          record.folderPath,
          record.uploadedAt,
          record.updatedAt,
        )
      if (record.projectId) this.#link(record.id, record.projectId)
    })
    this.#changed()
  }

  get(id: string) {
    const row = this.#db.prepare('SELECT * FROM assets WHERE id = ?').get(id) as AssetRow | undefined
    return row ? toRecord(row) : undefined
  }

  existing(ids: readonly string[]) {
    const rows = this.#db
      .prepare('SELECT id FROM assets WHERE id IN (SELECT value FROM json_each(?))')
      .all(JSON.stringify(ids)) as { id: string }[]
    return rows.map((row) => row.id)
  }

  byHash(hash: string) {
    const row = this.#db.prepare('SELECT * FROM assets WHERE hash = ?').get(hash) as AssetRow | undefined
    return row ? toRecord(row) : undefined
  }

  bySize(size: number) {
    const rows = this.#db.prepare('SELECT * FROM assets WHERE size = ?').all(size) as unknown as AssetRow[]
    return rows.map(toRecord)
  }

  all() {
    const rows = this.#db.prepare('SELECT * FROM assets ORDER BY uploaded_at DESC').all() as unknown as AssetRow[]
    return rows.map(toRecord)
  }

  list(filter: AssetFilter = {}) {
    const { where, params } = filtered(filter)
    const limit = Math.max(1, Math.min(filter.limit ?? LIST_LIMIT, LIST_LIMIT))
    const { sort, order } = filter.order ?? DEFAULT_ORDER
    if (sort === 'name') return this.#listByName(where, params, order === 'asc' ? 1 : -1, limit)
    const total = (this.#db.prepare(`SELECT COUNT(*) AS count FROM assets ${where}`).get(params) as { count: number })
      .count
    const direction = order === 'asc' ? 'ASC' : 'DESC'
    const orderBy =
      sort === 'size' ? `size ${direction}, uploaded_at DESC, id DESC` : `uploaded_at ${direction}, id ${direction}`
    const rows = this.#db
      .prepare(`SELECT * FROM assets ${where} ORDER BY ${orderBy} LIMIT ${limit}`)
      .all(params) as unknown as AssetRow[]
    return { records: rows.map(toRecord), total }
  }

  #listByName(where: string, params: Record<string, string | number>, sign: 1 | -1, limit: number) {
    const keys = this.#db
      .prepare(`SELECT id, name, uploaded_at FROM assets ${where}`)
      .all(params) as unknown as NameKey[]
    keys.sort((a, b) => sign * NAME_ORDER.compare(a.name, b.name) || newestFirst(a, b))
    const picked = keys.slice(0, limit).map((key) => key.id)
    const rows = this.#db
      .prepare('SELECT * FROM assets WHERE id IN (SELECT value FROM json_each(?))')
      .all(JSON.stringify(picked)) as unknown as AssetRow[]
    const byId = new Map(rows.map((row) => [row.id, row]))
    const records = picked.flatMap((id) => {
      const row = byId.get(id)
      return row ? [toRecord(row)] : []
    })
    return { records, total: keys.length }
  }

  matching(filter: AssetFilter) {
    const { where, params } = filtered(filter)
    return (this.#db.prepare(`SELECT COUNT(*) AS count FROM assets ${where}`).get(params) as { count: number }).count
  }

  facets(filter: AssetFilter): LibraryFacets {
    const counted = (rest: AssetFilter, sql: (where: string) => string) => {
      const { where, params } = filtered(rest)
      return this.#db.prepare(sql(where)).all(params) as { key: string; count: number }[]
    }
    const record = (rows: { key: string; count: number }[]) =>
      Object.fromEntries(rows.map(({ key, count }) => [key, count]))
    const place = { ...filter, show: null, collection: null, among: null }
    const { where, params } = filtered(place)
    const shows = this.#db
      .prepare(
        `SELECT COUNT(*) AS total, COALESCE(SUM(${FAVORITE}), 0) AS favorites, COALESCE(SUM(${LOOSE}), 0) AS loose FROM assets ${where}`,
      )
      .get(params) as { total: number; favorites: number; loose: number }
    return {
      all: shows.total,
      favorites: shows.favorites,
      loose: shows.loose,
      collections: record(
        counted(
          place,
          (where) =>
            `SELECT collection_id AS key, COUNT(*) AS count FROM collection_items
             WHERE asset_id IN (SELECT id FROM assets ${where}) GROUP BY collection_id`,
        ),
      ),
      kinds: record(
        counted(
          { ...filter, kind: null },
          (where) => `SELECT kind AS key, COUNT(*) AS count FROM assets ${where} GROUP BY kind`,
        ),
      ),
      projects: record(
        counted(
          { ...filter, project: null },
          (where) =>
            `SELECT project_id AS key, COUNT(DISTINCT asset_id) AS count FROM (
               SELECT id AS asset_id, project_id FROM assets WHERE project_id IS NOT NULL
               UNION SELECT asset_id, project_id FROM asset_projects
               UNION SELECT asset_id, project_id FROM asset_refs
             ) WHERE asset_id IN (SELECT id FROM assets ${where}) GROUP BY project_id`,
        ),
      ),
    }
  }

  maybeUnused() {
    const rows = this.#db
      .prepare(
        `SELECT id FROM assets WHERE kind <> 'render'
           AND id NOT IN (SELECT asset_id FROM asset_renders)
           AND id NOT IN (SELECT asset_id FROM asset_refs)`,
      )
      .all() as { id: string }[]
    return rows.map((row) => row.id)
  }

  notReferencedBy(projectId: string) {
    const rows = this.#db
      .prepare('SELECT id FROM assets WHERE id NOT IN (SELECT asset_id FROM asset_refs WHERE project_id = ?)')
      .all(projectId) as { id: string }[]
    return rows.map((row) => row.id)
  }

  count() {
    return (this.#db.prepare('SELECT COUNT(*) AS count FROM assets').get() as { count: number }).count
  }

  update(id: string, patch: { name?: string; kind?: AssetKind }) {
    const current = this.get(id)
    if (!current) return undefined
    const name = patch.name === undefined ? current.name : cleanName(patch.name)
    const kind = patch.kind ?? current.kind
    if (name === current.name && kind === current.kind) return current
    this.#db
      .prepare('UPDATE assets SET name = ?, kind = ?, updated_at = ? WHERE id = ?')
      .run(name, kind, this.#now(), id)
    this.#changed()
    return this.get(id)
  }

  keepFolderPath(id: string, folderPath: string) {
    const result = this.#db
      .prepare('UPDATE assets SET folder_path = ? WHERE id = ? AND folder_path IS NULL')
      .run(folderPath, id)
    if (result.changes > 0) this.#changed()
  }

  inFolder(folder: string) {
    const rows = this.#db
      .prepare(
        "SELECT * FROM assets WHERE folder_path LIKE :prefix ESCAPE '\\' ORDER BY folder_path, uploaded_at LIMIT :limit",
      )
      .all({ prefix: `${folder.replace(/[\\%_]/g, (ch) => `\\${ch}`)}/%`, limit: LIST_LIMIT }) as unknown as AssetRow[]
    return rows.map(toRecord)
  }

  #link(id: string, projectId: string) {
    const result = this.#db
      .prepare('INSERT OR IGNORE INTO asset_projects (asset_id, project_id, added_at) VALUES (?, ?, ?)')
      .run(id, projectId, this.#now())
    return result.changes > 0
  }

  linkProject(id: string, projectId: string) {
    if (this.#link(id, projectId)) this.#changed()
  }

  projectsOf(id: string) {
    const rows = this.#db
      .prepare('SELECT project_id FROM asset_projects WHERE asset_id = ? ORDER BY added_at')
      .all(id) as { project_id: string }[]
    return rows.map((row) => row.project_id)
  }

  usesOf(id: string): AssetUseRow[] {
    const rows = this.#db
      .prepare('SELECT project_id, path FROM asset_refs WHERE asset_id = ? ORDER BY project_id, path')
      .all(id) as { project_id: string; path: string }[]
    return rows.map((row) => ({ projectId: row.project_id, path: row.path }))
  }

  refsOfProject(projectId: string): ProjectRef[] {
    const rows = this.#db
      .prepare('SELECT asset_id, path FROM asset_refs WHERE project_id = ? ORDER BY path')
      .all(projectId) as { asset_id: string; path: string }[]
    return rows.map((row) => ({ assetId: row.asset_id, path: row.path }))
  }

  replaceRefs(projectId: string, refs: readonly ProjectRef[]) {
    const unknown = new Set<string>()
    const before = JSON.stringify(this.refsOfProject(projectId))
    transaction(this.#db, () => {
      this.#db.prepare('DELETE FROM asset_refs WHERE project_id = ?').run(projectId)
      const exists = this.#db.prepare('SELECT 1 FROM assets WHERE id = ?')
      const insert = this.#db.prepare(
        'INSERT OR IGNORE INTO asset_refs (asset_id, project_id, path, registered_at) VALUES (?, ?, ?, ?)',
      )
      const at = this.#now()
      const paths = new Set<string>()
      for (const ref of refs) {
        if (paths.has(ref.path)) continue
        paths.add(ref.path)
        if (!exists.get(ref.assetId)) unknown.add(ref.assetId)
        else insert.run(ref.assetId, projectId, ref.path, at)
      }
    })
    if (JSON.stringify(this.refsOfProject(projectId)) !== before) this.#changed()
    return { unknown: [...unknown] }
  }

  dropProjectRefs(projectId: string) {
    const result = this.#db.prepare('DELETE FROM asset_refs WHERE project_id = ?').run(projectId)
    if (result.changes > 0) this.#changed()
    return Number(result.changes)
  }

  dropUnknownProjectRefs(known: ReadonlySet<string>, registeredBefore: number) {
    const projects = this.#db.prepare('SELECT DISTINCT project_id FROM asset_refs').all() as { project_id: string }[]
    let dropped = 0
    for (const { project_id: projectId } of projects) {
      if (known.has(projectId)) continue
      const result = this.#db
        .prepare('DELETE FROM asset_refs WHERE project_id = ? AND registered_at < ?')
        .run(projectId, registeredBefore)
      dropped += Number(result.changes)
    }
    if (dropped > 0) this.#changed()
    return dropped
  }

  projectCounts() {
    const rows = this.#db
      .prepare(
        `SELECT project_id, COUNT(DISTINCT asset_id) AS count FROM (
           SELECT id AS asset_id, project_id FROM assets WHERE project_id IS NOT NULL
           UNION SELECT asset_id, project_id FROM asset_projects
           UNION SELECT asset_id, project_id FROM asset_refs
         ) GROUP BY project_id`,
      )
      .all() as { project_id: string; count: number }[]
    return rows.map((row) => ({ projectId: row.project_id, count: row.count }))
  }

  addRender(id: string, render: RenderRow) {
    transaction(this.#db, () => {
      this.#link(id, render.projectId)
      this.#db
        .prepare(
          `INSERT INTO asset_renders (asset_id, project_id, round, composition, note, rendered_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (asset_id, project_id, round) DO UPDATE SET
             composition = excluded.composition, note = excluded.note, rendered_at = excluded.rendered_at`,
        )
        .run(id, render.projectId, render.round, render.composition, render.note, render.renderedAt)
    })
    this.#changed()
  }

  rendersOf(id: string): RenderRow[] {
    const rows = this.#db
      .prepare(
        'SELECT project_id, round, composition, note, rendered_at FROM asset_renders WHERE asset_id = ? ORDER BY rendered_at, round',
      )
      .all(id) as { project_id: string; round: number; composition: string; note: string; rendered_at: number }[]
    return rows.map((row) => ({
      projectId: row.project_id,
      round: row.round,
      composition: row.composition,
      note: row.note,
      renderedAt: row.rendered_at,
    }))
  }

  projectDeletion(projectId: string): ProjectDeletionPlan {
    const rows = this.#db
      .prepare(
        `SELECT * FROM assets WHERE project_id = ?
           OR id IN (SELECT asset_id FROM asset_projects WHERE project_id = ?)
         ORDER BY uploaded_at, id`,
      )
      .all(projectId, projectId) as unknown as AssetRow[]
    const users = this.#db.prepare(
      'SELECT DISTINCT project_id FROM asset_refs WHERE asset_id = ? AND project_id <> ? ORDER BY project_id',
    )
    const bringers = this.#db.prepare(
      'SELECT project_id FROM asset_projects WHERE asset_id = ? AND project_id <> ? ORDER BY added_at',
    )
    const plan: ProjectDeletionPlan = { remove: [], keep: [] }
    for (const row of rows) {
      const record = toRecord(row)
      const usedBy = (users.all(record.id, projectId) as { project_id: string }[]).map((use) => use.project_id)
      const broughtBy = (bringers.all(record.id, projectId) as { project_id: string }[]).map((use) => use.project_id)
      if (usedBy.length || broughtBy.length || record.projectId === null) plan.keep.push({ record, usedBy, broughtBy })
      else plan.remove.push(record)
    }
    return plan
  }

  removeForProject(id: string, projectId: string) {
    const removed = transaction(this.#db, () => {
      this.#db.prepare('DELETE FROM asset_refs WHERE asset_id = ? AND project_id = ?').run(id, projectId)
      return this.#db.prepare('DELETE FROM assets WHERE id = ?').run(id).changes > 0
    })
    if (removed) this.#changed()
    return removed
  }

  forgetProject(projectId: string, keep: readonly string[] = []) {
    const kept = JSON.stringify(keep)
    const others = 'NOT IN (SELECT value FROM json_each(?))'
    transaction(this.#db, () => {
      this.#db.prepare(`DELETE FROM asset_refs WHERE project_id = ? AND asset_id ${others}`).run(projectId, kept)
      this.#db.prepare(`DELETE FROM asset_renders WHERE project_id = ? AND asset_id ${others}`).run(projectId, kept)
      this.#db.prepare(`DELETE FROM asset_projects WHERE project_id = ? AND asset_id ${others}`).run(projectId, kept)
      this.#db.prepare(`UPDATE assets SET project_id = NULL WHERE project_id = ? AND id ${others}`).run(projectId, kept)
    })
    this.#changed()
  }

  remove(id: string, dropFile: () => void = () => {}) {
    const removed = transaction(this.#db, () => {
      if (this.#db.prepare('DELETE FROM assets WHERE id = ?').run(id).changes === 0) return false
      dropFile()
      return true
    })
    if (removed) this.#changed()
    return removed
  }
}
