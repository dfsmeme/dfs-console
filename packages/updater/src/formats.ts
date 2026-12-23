import { DatabaseSync } from 'node:sqlite'
import { copyOf } from '@dfs/contracts'
import { databaseCopy } from './copy/database.ts'
import { regularDatabase } from './data.ts'

export const pluginFormats = {
  assets: { name: 'data/assets/assets.db', version: 4, table: 'assets', fields: 'id, hash, name, uploaded_at' },
  styles: {
    name: 'data/styles/style-library.db',
    version: 5,
    table: 'styles',
    fields: 'id, name, version, created_at',
  },
  effects: {
    name: 'data/styles/effects/effect-library.db',
    version: 1,
    table: 'effects',
    fields: 'id, version, state, created_at, updated_at, deleted_at',
  },
  storyboard: {
    name: 'data/storyboard/storyboard.db',
    version: 7,
    table: 'panel_boards',
    fields: 'project_id, revision, doc, updated_at',
  },
  shotlist: {
    name: 'data/shotlist/shotlist.db',
    version: 1,
    table: 'shot_lists',
    fields: 'project_id, revision, doc, updated_at',
  },
  topics: {
    name: 'data/topics/topics.db',
    version: 1,
    table: 'topics',
    fields: 'project_id, revision, title, brief, kind, selected, created_at, updated_at',
  },
} as const
export type PluginDatabase = keyof typeof pluginFormats
export const pluginDatabases = Object.keys(pluginFormats) as PluginDatabase[]
export const ownerOf = (id: PluginDatabase) => (id === 'effects' ? 'styles' : id)

const baseTables: Record<PluginDatabase, string[]> = {
  assets: ['asset_projects', 'asset_refs', 'uploads'],
  styles: ['sections', 'materials', 'examples', 'meta'],
  effects: ['effect_versions', 'effect_drafts'],
  storyboard: ['panel_versions', 'panel_turns'],
  shotlist: ['shot_versions', 'motion_versions', 'shot_turns'],
  topics: ['leads', 'lead_seen', 'sources', 'runs', 'outlines', 'materials', 'jobs', 'note_folders'],
}
const currentTables: Record<PluginDatabase, string[]> = {
  assets: [
    'asset_locations',
    'linked_sources',
    'source_projects',
    'offline_links',
    'offline_pins',
    'offline_cache',
    'offline_jobs',
  ],
  styles: ['versions', 'version_examples', 'material_sets', 'proposals', 'original_sets', 'drafts', 'draft_files'],
  effects: [],
  storyboard: [
    'main_style_pending',
    'style_inherit_since',
    'climb_bases',
    'climb_drafts',
    'climb_decisions',
    'panel_seen',
    'used_ids',
    'asset_names',
  ],
  shotlist: ['shot_seen', 'storyboard_briefs', 'asset_names'],
  topics: [],
}

export function inspectFormat(db: DatabaseSync, id: PluginDatabase) {
  const { name, version, table, fields } = pluginFormats[id]
  const from = Number(db.prepare('PRAGMA user_version').get()?.user_version)
  if (from > version) throw new Error(copyOf(databaseCopy).newer(name, from, version))
  const tables = new Set(
    db
      .prepare("SELECT name FROM sqlite_schema WHERE type='table'")
      .all()
      .map((row) => row.name),
  )
  const blank = from === 0 && !db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get()
  if (!blank) {
    const legacyBoard = id === 'storyboard' && from < 3 && !tables.has(table) && tables.has('storyboards')
    if (from < 0 || (!tables.has(table) && !legacyBoard)) throw new Error(copyOf(databaseCopy).invalid(name))
    if (legacyBoard) db.prepare('SELECT project_id,doc FROM storyboards LIMIT 0')
    else db.prepare(`SELECT ${fields} FROM ${table} LIMIT 0`)
    if (id === 'effects') {
      db.prepare('SELECT effect_id,version,at,by,action,changes,state FROM effect_versions LIMIT 0')
      db.prepare('SELECT effect_id,kind,base,state,thread,frames,created_at,updated_at FROM effect_drafts LIMIT 0')
      if (from === 0) {
        for (const source of ['effects', 'effect_versions', 'effect_drafts']) {
          const invalid = db
            .prepare(`SELECT 1 FROM ${source} WHERE CASE WHEN json_valid(state) THEN
            json_type(state, '$.name') IS NOT 'text' OR json_type(state, '$.description') IS NOT 'text'
            OR json_type(state, '$.files') IS NOT 'array' OR json_type(state, '$.originals') IS NOT 'array'
            ELSE 1 END LIMIT 1`)
            .get()
          if (invalid) throw new Error(copyOf(databaseCopy).invalid(name))
        }
      }
    }
    const required = baseTables[id]
    if (!legacyBoard && required.some((item) => !tables.has(item))) throw new Error(copyOf(databaseCopy).invalid(name))
    if (
      id === 'assets' &&
      from === 3 &&
      ['asset_locations', 'linked_sources', 'source_projects'].some((item) => !tables.has(item))
    )
      throw new Error(copyOf(databaseCopy).invalid(name))
    if (from === version && currentTables[id].some((item) => !tables.has(item)))
      throw new Error(copyOf(databaseCopy).invalid(name))
  }
  const missing = (table: string, fields: string[]) => {
    const columns = new Set(
      db
        .prepare('SELECT name FROM pragma_table_info(?)')
        .all(table)
        .map((row) => row.name),
    )
    return fields.some((name) => !columns.has(name))
  }
  const pending =
    from < version ||
    (id === 'storyboard' && !tables.has('visual_jobs')) ||
    (id === 'assets' &&
      ([
        'asset_renders',
        'asset_origins',
        'collections',
        'collection_items',
        'asset_favorites',
        'file_hashes',
        'upload_batches',
      ].some((name) => !tables.has(name)) ||
        missing('asset_projects', ['available_only', 'from_source']) ||
        missing('assets', ['folder_path', 'preservation']) ||
        missing('asset_locations', [
          'state',
          'fingerprint',
          'candidate',
          'candidate_identity',
          'root_identity',
          'directories',
        ]) ||
        missing('asset_refs', ['copy_file', 'copy_stamp']) ||
        missing('uploads', [
          'folder_path',
          'batch_id',
          'ordinal',
          'last_modified',
          'lease_device',
          'lease_until',
          'sha256',
          'expired_at',
          'origin',
        ]))) ||
    (id === 'styles' &&
      (['collections', 'collection_items', 'item_favorites'].some((name) => !tables.has(name)) ||
        missing('styles', ['originals', 'curation']) ||
        missing('versions', ['proposal', 'originals', 'curation']) ||
        missing('examples', ['counter']) ||
        missing('version_examples', ['counter']) ||
        missing('proposals', ['example_id', 'tier'])))
  return { from, blank, pending }
}

export function probePlugin(file: string, id: PluginDatabase) {
  if (!regularDatabase(file)) return null
  const db = new DatabaseSync(file, { readOnly: true, timeout: 5000 })
  try {
    return inspectFormat(db, id)
  } finally {
    db.close()
  }
}
