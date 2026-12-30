import { ASSET_NAME_LIMIT, type AssetId, AssetKind } from '@dfs/contracts'
import { Collections, type ItemMarks } from '@dfs/plugin-server/collections'
import { transaction } from '@dfs/plugin-server/database'
import type {
  AssetLocation,
  AssetShow,
  LibraryFacets,
  MediaClass,
  MediaInfo,
  Preservation,
  SourceFolder,
} from '../shared/api.ts'
import { type AssetOrder, DEFAULT_ORDER } from '../shared/asset-sort.ts'
import type { Database } from './db.ts'
import { randomId } from './hash.ts'
import { EMPTY_INFO } from './probe.ts'
import { VerifiedFiles } from './verified-files.ts'

export interface AssetRecord {
  id: AssetId
  hash: string
  name: string
  kind: AssetKind
  guessedKind: AssetKind
  preservation?: Preservation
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
  source?: string | null
  folder?: string | null
  remote?: boolean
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

export interface SearchFilter extends Omit<AssetFilter, 'project'> {
  project?: string | readonly string[] | null
  minSeconds?: number
  maxSeconds?: number
}

export interface AssetCursor {
  uploadedAt: number
  id: string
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
  preservation: Preservation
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

function kindOf(value: string): AssetKind {
  const kind = AssetKind.safeParse(value)
  return kind.success ? kind.data : 'other'
}

function toRecord(row: AssetRow): AssetRecord {
  return {
    id: row.id as AssetId,
    hash: row.hash,
    name: row.name,
    kind: kindOf(row.kind),
    guessedKind: kindOf(row.guessed_kind),
    ...(row.preservation === 'managed' ? {} : { preservation: row.preservation }),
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

function projectScope(remote: boolean, multiple = false) {
  const match = multiple ? 'IN (SELECT value FROM json_each(:project))' : '= :project'
  return `(project_id ${match}
    OR id IN (SELECT asset_id FROM asset_projects WHERE project_id ${match} ${remote ? 'AND available_only = 0' : ''})
    OR id IN (SELECT asset_id FROM asset_refs WHERE project_id ${match}))`
}

export interface ProbedAsset {
  record: AssetRecord
  previousKind: AssetKind
}

type LibraryListener = (revision: number, probed?: ProbedAsset) => void

const FAVORITE = 'id IN (SELECT asset_id FROM asset_favorites)'
const LOOSE = 'id NOT IN (SELECT asset_id FROM collection_items)'
const IN_FOLDER = 'source = :source AND substr(path, 1, length(:prefix)) = :prefix'
const PATH_MATCH = "path LIKE :query ESCAPE '\\'"

type FindRow = Pick<AssetRecord, 'id' | 'name' | 'kind' | 'duration' | 'width' | 'height' | 'uploadedAt' | 'folderPath'>
export type FoundAsset = FindRow & ItemMarks

function locationScope(filter: SearchFilter) {
  const conditions = []
  if (filter.source) conditions.push(IN_FOLDER)
  if (Array.isArray(filter.project))
    conditions.push(`(NOT EXISTS (
    SELECT 1 FROM asset_projects p WHERE p.asset_id=asset_locations.asset_id AND p.from_source=1
      AND p.project_id IN (SELECT value FROM json_each(:project))
  ) OR EXISTS (
    SELECT 1 FROM source_projects p WHERE p.source=asset_locations.source
      AND p.project_id IN (SELECT value FROM json_each(:project))
      AND (p.folder='' OR substr(path,instr(path,'/')+1,length(p.folder)+1)=p.folder||'/')
  ))`)
  return conditions.length ? ` AND ${conditions.join(' AND ')}` : ''
}

function filtered(filter: SearchFilter) {
  const clauses: string[] = []
  const params: Record<string, string | number> = {}
  if (filter.minSeconds !== undefined) {
    clauses.push('duration >= :min')
    params.min = filter.minSeconds
  }
  if (filter.maxSeconds !== undefined) {
    clauses.push('duration <= :max')
    params.max = filter.maxSeconds
  }
  if (filter.project) {
    clauses.push(projectScope(!!filter.remote, typeof filter.project !== 'string'))
    params.project = typeof filter.project === 'string' ? filter.project : JSON.stringify(filter.project)
  }
  if (filter.source) {
    clauses.push(`id IN (SELECT asset_id FROM asset_locations WHERE 1${locationScope(filter)})`)
    params.source = filter.source
    params.prefix = filter.folder ? `${filter.folder}/` : ''
  }
  if (filter.kind) {
    clauses.push('kind = :kind')
    params.kind = filter.kind
  }
  const query = filter.query?.trim()
  if (query) {
    const name = "name LIKE :query ESCAPE '\\'"
    const path = `${PATH_MATCH}${locationScope(filter)}`
    clauses.push(filter.remote ? name : `(${name} OR id IN (SELECT asset_id FROM asset_locations WHERE ${path}))`)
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
  readonly run = randomId('catalog')
  readonly files = new VerifiedFiles()
  readonly #db: Database
  readonly #now: () => number
  #revision = 0
  #folders: SourceFolder[] | null = null
  readonly #listeners = new Set<LibraryListener>()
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

  sourceChanged() {
    this.#changed()
  }

  probed(id: string, info: MediaInfo, media: MediaClass, guessedKind: AssetKind) {
    const previous = this.get(id)
    if (!previous) return undefined
    this.#db
      .prepare(
        `UPDATE assets SET media=?, info=?,duration=?,width=?,height=?,kind=CASE WHEN kind=guessed_kind THEN ? ELSE kind END,guessed_kind=? WHERE id=?`,
      )
      .run(media, JSON.stringify(info), info.duration, info.width, info.height, guessedKind, guessedKind, id)
    const record = this.get(id) ?? previous
    this.#changed({ record, previousKind: previous.kind })
    return record
  }

  preserve(id: string, mode: Preservation) {
    if (this.#db.prepare('UPDATE assets SET preservation=? WHERE id=? AND preservation<>?').run(mode, id, mode).changes)
      this.#changed()
  }

  pinned(id: string) {
    return !!this.#db.prepare('SELECT 1 FROM offline_pins WHERE asset_id=?').get(id)
  }

  downloaded(id: string) {
    return !!this.#db.prepare('SELECT 1 FROM offline_cache WHERE asset_id=?').get(id)
  }

  restored(id: string, stamp: string, origin: string) {
    this.#db.prepare('UPDATE offline_cache SET stamp=?,origin=? WHERE asset_id=?').run(stamp, origin, id)
    this.#changed()
  }

  retain(id: string) {
    this.#db.prepare('DELETE FROM offline_cache WHERE asset_id=?').run(id)
  }

  associations(id: string) {
    return this.#db
      .prepare('SELECT project_id FROM asset_projects WHERE asset_id=? AND available_only=1')
      .all(id)
      .map((row) => String(row.project_id))
  }

  detach(id: string, project: string) {
    if (
      this.#db
        .prepare('DELETE FROM asset_projects WHERE asset_id=? AND project_id=? AND available_only=1')
        .run(id, project).changes
    )
      this.#changed()
  }

  get revision() {
    return this.#revision
  }

  onChange(listener: LibraryListener) {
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

  #changed(probed?: ProbedAsset) {
    if (!probed) this.#folders = null
    if (this.#held > 0) {
      this.#waiting = true
      return
    }
    this.#revision += 1
    for (const listener of this.#listeners) listener(this.#revision, probed)
  }

  insert(
    record: AssetRecord,
    location: AssetLocation = { source: 'device', root: '', path: record.folderPath ?? record.name },
    availableTo: string | null = null,
    cache?: { stamp: string; origin: string },
  ) {
    const write = () => {
      this.#db
        .prepare(
          `INSERT INTO assets (id, hash, name, kind, guessed_kind, file_key, preservation, ext, mime_type, media, size, duration, width, height, info, project_id, source_path, folder_path, uploaded_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          record.id,
          record.hash,
          record.name,
          record.kind,
          record.guessedKind,
          record.fileKey,
          record.preservation ?? 'managed',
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
      if (cache)
        this.#db
          .prepare('INSERT INTO offline_cache(asset_id,stamp,origin) VALUES(?,?,?)')
          .run(record.id, cache.stamp, cache.origin)
      this.#addLocation(record.id, location)
      if (record.projectId) this.#link(record.id, record.projectId)
      if (availableTo) this.#link(record.id, availableTo, true)
    }
    if (this.#db.isTransaction) write()
    else transaction(this.#db, write)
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

  cachedCandidates(filter: SearchFilter, hashes: string[]) {
    const { where, params } = filtered(filter)
    return this.#db
      .prepare(`SELECT id,hash FROM assets ${where} ${where ? 'AND' : 'WHERE'}
      hash IN (SELECT value FROM json_each(:hashes))`)
      .all({ ...params, hashes: JSON.stringify(hashes) }) as { id: string; hash: string }[]
  }

  sourceLevel(filter: SearchFilter, limit: number, offset: number) {
    const { where, params } = filtered(filter)
    const rows = this.#db
      .prepare(`WITH paths AS (
      SELECT source, asset_id, substr(path, length(:base)+1) AS rest FROM asset_locations
      WHERE asset_id IN (SELECT id FROM assets ${where})${locationScope(filter)}
    ), children AS (
      SELECT source, asset_id, CASE WHEN instr(rest, '/') > 0
        THEN :base || substr(rest,1,instr(rest,'/')-1) END AS folder FROM paths
    )
    SELECT source,folder,COUNT(DISTINCT asset_id) AS count FROM children GROUP BY source, folder
    ORDER BY folder, source LIMIT :limit OFFSET :offset`)
      .all({ ...params, base: filter.folder ? `${filter.folder}/` : '', limit, offset })
    return rows as { source: string; folder: string | null; count: number }[]
  }

  missingDurations(filter: SearchFilter, cursor: AssetCursor | null, limit: number) {
    const { where, params } = filtered({ ...filter, minSeconds: undefined, maxSeconds: undefined })
    return this.#db
      .prepare(`SELECT id,uploaded_at AS uploadedAt FROM assets ${where} ${where ? 'AND' : 'WHERE'}
      duration IS NULL AND media IN ('audio','video') AND preservation <> 'managed'
      ${cursor ? 'AND (uploaded_at,id) < (:at,:last)' : ''} ORDER BY uploaded_at DESC,id DESC LIMIT :limit`)
      .all({ ...params, ...(cursor ? { at: cursor.uploadedAt, last: cursor.id } : {}), limit }) as {
      id: string
      uploadedAt: number
    }[]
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

  findPage(filter: SearchFilter, cursor: AssetCursor | null, limit: number, offset = 0) {
    const { where, params } = filtered(filter)
    const after = cursor ? '(uploaded_at, id) < (:uploadedAt, :id)' : '1'
    const bindings = { ...params, ...cursor }
    const groups = this.#db
      .prepare(`SELECT kind, COUNT(*) AS count, COUNT(*) FILTER (WHERE ${after}) AS remaining
        FROM assets ${where} GROUP BY kind`)
      .all(bindings) as { kind: string; count: number; remaining: number }[]
    const counts = new Map<AssetKind, number>()
    let total = 0
    let remaining = 0
    for (const group of groups) {
      const kind = kindOf(group.kind)
      counts.set(kind, (counts.get(kind) ?? 0) + group.count)
      total += group.count
      remaining += group.remaining
    }
    const path =
      params.query && !filter.remote ? `coalesce(min(path) FILTER (WHERE ${PATH_MATCH}), min(path))` : 'min(path)'
    const rows = this.#db
      .prepare(`SELECT id, name, kind, duration, width, height, uploaded_at AS uploadedAt,
        (SELECT ${path} FROM asset_locations WHERE asset_id=assets.id${locationScope(filter)}) AS folderPath
        FROM assets ${where} ${where ? 'AND' : 'WHERE'} ${after}
        ORDER BY uploaded_at DESC, id DESC LIMIT :limit OFFSET :offset`)
      .all({ ...bindings, limit, offset }) as FindRow[]
    const marks = this.collections.marks(rows.map((row) => row.id))
    const assets: FoundAsset[] = rows.map((row) => ({ ...row, kind: kindOf(row.kind), ...marks(row.id) }))
    return { assets, counts, total, remaining }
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
      all: filter.source ? this.matching({ ...place, source: null, folder: null }) : shows.total,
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

  correctSize(id: string, size: number) {
    this.#db.prepare('UPDATE assets SET size = ?, updated_at = ? WHERE id = ?').run(size, this.#now(), id)
    this.#changed()
  }

  #addLocation(id: string, location: AssetLocation) {
    return (
      this.#db
        .prepare('INSERT OR IGNORE INTO asset_locations (asset_id,source,root,path) VALUES (?,?,?,?)')
        .run(id, location.source, location.root, location.path).changes > 0
    )
  }

  rememberLocation(id: string, location: AssetLocation) {
    if (!this.#addLocation(id, location)) return
    if (location.path.includes('/'))
      this.#db.prepare('UPDATE assets SET folder_path = ? WHERE id = ? AND folder_path IS NULL').run(location.path, id)
    this.#changed()
  }

  locations(id: string) {
    return this.#db
      .prepare('SELECT source, root, path FROM asset_locations WHERE asset_id = ? ORDER BY source, path')
      .all(id) as unknown as AssetLocation[]
  }

  folders(): SourceFolder[] {
    if (this.#folders) return this.#folders
    const folders = new Map<string, SourceFolder>()
    const seen = new Set<string>()
    let previous = ''
    for (const row of this.#db
      .prepare('SELECT asset_id, source, root, path FROM asset_locations WHERE instr(path, ?) > 0 ORDER BY asset_id')
      .iterate('/')) {
      const { asset_id, source, root, path } = row as unknown as AssetLocation & { asset_id: string }
      if (asset_id !== previous) seen.clear()
      previous = asset_id
      for (let i = path.indexOf('/'); i >= 0; i = path.indexOf('/', i + 1)) {
        const folder = path.slice(0, i)
        const key = `${source}/${folder}`
        if (seen.has(key)) continue
        seen.add(key)
        const entry = folders.get(key)
        if (entry) entry.count++
        else folders.set(key, { source, root, path: folder, count: 1 })
      }
    }
    this.#folders = [...folders.values()].sort((a, b) => a.path.localeCompare(b.path))
    return this.#folders
  }

  associate(ids: readonly string[], projectId: string, fromSource = false) {
    const result = this.#db
      .prepare(`INSERT INTO asset_projects(asset_id,project_id,added_at,available_only,from_source)
      SELECT id, ?, ?, 1,? FROM assets WHERE id IN (SELECT value FROM json_each(?))
      ON CONFLICT(asset_id,project_id) DO UPDATE SET from_source=0 WHERE from_source=1 AND excluded.from_source=0`)
      .run(projectId, this.#now(), Number(fromSource), JSON.stringify(ids))
    if (result.changes) this.#changed()
  }

  folderPaths(folder: string, source?: string) {
    const prefix = `${folder}/`
    const rows = this.#db
      .prepare(`SELECT asset_id, MIN(path) AS path FROM asset_locations
      WHERE (:source IS NULL OR source = :source) AND substr(path, 1, length(:prefix)) = :prefix
      GROUP BY asset_id ORDER BY path`)
      .all({ source: source ?? null, prefix }) as { asset_id: string; path: string }[]
    return new Map(rows.map(({ asset_id, path }) => [asset_id, path]))
  }

  inFolder(folder: string, source?: string) {
    const paths = this.folderPaths(folder, source)
    const ids = [...paths.keys()].slice(0, LIST_LIMIT)
    const rows = this.#db
      .prepare('SELECT * FROM assets WHERE id IN (SELECT value FROM json_each(?))')
      .all(JSON.stringify(ids)) as unknown as AssetRow[]
    const records = new Map(rows.map((row) => [row.id, toRecord(row)]))
    return ids.flatMap((id) => {
      const record = records.get(id)
      return record ? [{ ...record, folderPath: paths.get(id) ?? record.folderPath }] : []
    })
  }

  #link(id: string, projectId: string, availableOnly = false, fromSource = false) {
    const result = this.#db
      .prepare(`INSERT INTO asset_projects (asset_id, project_id, added_at, available_only,from_source) VALUES (?, ?, ?, ?,?)
         ON CONFLICT(asset_id,project_id) DO UPDATE SET available_only = excluded.available_only,from_source=0
         WHERE available_only = 1 AND (excluded.available_only = 0 OR (from_source=1 AND excluded.from_source=0))`)
      .run(id, projectId, this.#now(), Number(availableOnly), Number(fromSource))
    return result.changes > 0
  }

  linkProject(id: string, projectId: string, availableOnly = false, fromSource = false) {
    if (this.#link(id, projectId, availableOnly, fromSource)) this.#changed()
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

  hasUnverifiedSource(project: string) {
    return !!this.#db
      .prepare(
        `SELECT 1 FROM assets WHERE ${projectScope(false)}
         AND id IN (SELECT asset_id FROM asset_locations WHERE state IS NOT NULL AND root_identity IS NULL) LIMIT 1`,
      )
      .get({ project })
  }

  projectCopy(file: string, stamp: string) {
    return !!this.#db.prepare('SELECT 1 FROM asset_refs WHERE copy_file=? AND copy_stamp=?').get(file, stamp)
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
      const previous = new Map(
        this.#db
          .prepare(
            'SELECT asset_id,path,copy_file,copy_stamp FROM asset_refs WHERE project_id=? AND copy_file IS NOT NULL',
          )
          .all(projectId)
          .map((row) => [row.path, row]),
      )
      this.#db.prepare('DELETE FROM asset_refs WHERE project_id = ?').run(projectId)
      const exists = this.#db.prepare('SELECT 1 FROM assets WHERE id = ?')
      const insert = this.#db.prepare(
        'INSERT INTO asset_refs (asset_id, project_id, path, registered_at, copy_file, copy_stamp) VALUES (?, ?, ?, ?, ?, ?)',
      )
      const at = this.#now()
      const paths = new Set<string>()
      for (const ref of refs) {
        if (paths.has(ref.path)) continue
        paths.add(ref.path)
        if (!exists.get(ref.assetId)) unknown.add(ref.assetId)
        else {
          this.retain(ref.assetId)
          const copy = previous.get(ref.path)
          const keep = copy?.asset_id === ref.assetId ? copy : null
          insert.run(ref.assetId, projectId, ref.path, at, keep?.copy_file ?? null, keep?.copy_stamp ?? null)
        }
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
      if (
        usedBy.length ||
        broughtBy.length ||
        this.pinned(record.id) ||
        record.projectId === null ||
        record.preservation ||
        this.#db.prepare('SELECT 1 FROM asset_locations WHERE asset_id=? AND state IS NOT NULL').get(record.id)
      )
        plan.keep.push({ record, usedBy, broughtBy })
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
    this.#db.prepare('DELETE FROM source_projects WHERE project_id=?').run(projectId)
    this.#db.prepare('DELETE FROM offline_links WHERE project_id=?').run(projectId)
    this.#db.prepare('DELETE FROM offline_pins WHERE project_id=?').run(projectId)
    this.#db.prepare('DELETE FROM offline_jobs WHERE project_id=?').run(projectId)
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
