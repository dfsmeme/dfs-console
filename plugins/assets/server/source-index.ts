import { type FSWatcher, realpathSync, watch } from 'node:fs'
import { lstat, realpath } from 'node:fs/promises'
import path from 'node:path'
import {
  copyOf,
  hostPlatform,
  ignoredEntry,
  isInsideHostPath,
  newAssetId,
  assetScanCopy as scanCopy,
} from '@dfs/contracts'
import { transaction } from '@dfs/plugin-server/database'
import { z } from 'zod'
import type { ImportJob, LocationState, SourceScope, SourceSelection } from '../shared/api.ts'
import { sourceCopy } from '../shared/copy/sources.ts'
import { importerCopy } from './copy/importer.ts'
import { fileKeyFor, randomId } from './hash.ts'
import { errorText, type Importer, scanDirectory } from './importer.ts'
import { cleanName } from './library.ts'
import { fingerprint, identity, openProjectFile, projectRelPath } from './open-file.ts'
import type { Originals } from './originals.ts'
import { AUDIO_EXTENSIONS, EMPTY_INFO, extensionOf, IMAGE_EXTENSIONS, isMediaExtension, mimeOf } from './probe.ts'
import { SourceProtection } from './source-protection.ts'
import { hashing, settled } from './take-file.ts'

type Source = {
  id: string
  root: string
  identity: string
  scope: string
  offline: number
  warning: string | null
  added: number
}
type Entry = {
  asset_id: string
  path: string
  state: LocationState
  hash: string
  fingerprint: string
  candidate: string | null
}
type Found = { rel: string; hash: string; size: number; stamp: string; directories: string }
export type Acceptance = { path: string; hash: string }
const WARNING_PATHS_KEPT = 20
const WARNING_PATHS_SHOWN = 3
const StoredWarning = z.object({
  reason: z.enum(['unavailable', 'mismatch', 'watch']),
  paths: z.array(z.string()).optional(),
})
type StoredWarning = z.infer<typeof StoredWarning>
const storeWarning = (warning: StoredWarning) => JSON.stringify(warning)
function readWarning(stored: string | null) {
  if (!stored?.startsWith('{')) return null
  try {
    return StoredWarning.safeParse(JSON.parse(stored)).data ?? null
  } catch {
    return null
  }
}
export function warningText(stored: string | null) {
  const warning = readWarning(stored)
  if (!warning) return stored
  const text = copyOf(sourceCopy)[warning.reason]
  const paths = warning.paths?.slice(0, WARNING_PATHS_SHOWN).join(', ')
  return paths ? `${text} ${paths}` : text
}
function under(rel: string, tree: string) {
  return !tree || rel === tree || rel.startsWith(`${tree}/`)
}
function range(scope: SourceScope) {
  const files = new Set(scope.files)
  const trees = new Set(scope.trees)
  const parents = new Set<string>()
  for (const rel of [...files, ...trees]) {
    for (let at = rel.indexOf('/'); at >= 0; at = rel.indexOf('/', at + 1)) parents.add(rel.slice(0, at))
  }
  function covered(rel: string) {
    if (trees.has('') || trees.has(rel)) return true
    for (let at = rel.indexOf('/'); at >= 0; at = rel.indexOf('/', at + 1)) if (trees.has(rel.slice(0, at))) return true
    return false
  }
  const descend = (rel: string) => parents.has(rel) || covered(rel)
  const include = (rel: string) => files.has(rel) || (scope.top && !rel.includes('/')) || descend(rel)
  return { include, descend, covered }
}

export class SourceIndex {
  readonly #watchers = new Map<string, Map<string, FSWatcher>>()
  readonly #dirty = new Map<string, Set<string>>()
  readonly #blind = new Map<string, Set<string>>()
  #timer?: NodeJS.Timeout
  #closed = false
  readonly originals: Originals
  readonly importer: Importer
  readonly #dirOf?: (id: string) => Promise<string | null>
  constructor(originals: Originals, importer: Importer, dirOf?: (id: string) => Promise<string | null>) {
    this.#dirOf = dirOf
    this.originals = originals
    this.importer = importer
  }
  get db() {
    return this.originals.db
  }
  get library() {
    return this.originals.library
  }
  get(id: string) {
    return this.db.prepare('SELECT * FROM linked_sources WHERE id=?').get(id) as Source | undefined
  }
  rows() {
    return this.db.prepare('SELECT * FROM linked_sources').all() as Source[]
  }
  entries(id: string) {
    return this.db
      .prepare(
        `SELECT l.*,a.hash FROM asset_locations l JOIN assets a ON a.id=l.asset_id WHERE source=? AND state NOT IN ('previous','archived') ORDER BY path`,
      )
      .all(id) as unknown as Entry[]
  }
  #protection?: SourceProtection
  #origins() {
    if (this.#protection?.revision !== this.library.revision)
      this.#protection = new SourceProtection(this.originals, this.library.revision)
    return this.#protection
  }
  async rememberCopy(projectId: string, file: string, rel: string, key: string) {
    const project = await this.#dirOf?.(projectId)
    if (
      !project ||
      projectRelPath(project, rel) !== rel ||
      path.join(project, rel) !== file ||
      (await realpath(file)) !== file
    )
      return
    const info = await lstat(file, { bigint: true })
    if (!info.isFile() || identity(info) !== key) return
    this.db
      .prepare('UPDATE asset_refs SET copy_file=?,copy_stamp=? WHERE project_id=? AND path=?')
      .run(file, fingerprint(info), projectId, rel)
  }
  protectedFile(file: string, key: string | null, projectId: string | null = null) {
    return this.#origins().protectedFile(file, key, projectId)
  }
  inProject(dir: string | null, projectId: string | null = null) {
    const rows = this.rows()
    if (!dir) return rows.length > 0 || this.#origins().inProject(null, projectId)
    let projectDir = dir
    try {
      projectDir = realpathSync(dir)
    } catch {}
    return (
      rows.some((source) => {
        if (isInsideHostPath(source.root, projectDir, hostPlatform())) return true
        if (!isInsideHostPath(projectDir, source.root, hostPlatform())) return false
        const prefix = path.relative(source.root, projectDir).split(path.sep).join('/')
        return range(JSON.parse(source.scope)).descend(prefix)
      }) || this.#origins().inProject(projectDir, projectId)
    )
  }
  async root(dir: string) {
    const storage = await realpath(this.originals.gate.root).catch(() => path.resolve(this.originals.gate.root))
    const root = await realpath(dir).catch(() => null)
    if (
      !path.isAbsolute(dir) ||
      !root ||
      !path.basename(root) ||
      isInsideHostPath(root, storage, hostPlatform()) ||
      isInsideHostPath(storage, root, hostPlatform()) ||
      (await lstat(dir)).isSymbolicLink()
    )
      throw new Error(copyOf(sourceCopy).invalid)
    const info = await lstat(root, { bigint: true })
    if (!info.isDirectory()) throw new Error(copyOf(sourceCopy).invalid)
    return { root, identity: identity(info) }
  }
  async confirmLocation(source: Source, entry: Entry) {
    if (entry.state !== 'online') return false
    try {
      if (identity(await lstat(source.root, { bigint: true })) !== source.identity) return false
    } catch {
      return false
    }
    const file = path.join(source.root, entry.path.slice(entry.path.indexOf('/') + 1))
    if ((await realpath(file).catch(() => null)) !== file) return false
    const info = await lstat(file, { bigint: true }).catch(() => null)
    return !!info && fingerprint(info) === entry.fingerprint
  }
  async create(selection: SourceSelection, job: ImportJob, signal: AbortSignal) {
    const { root, identity } = await this.root(selection.root)
    const scope = JSON.stringify(selection.scope)
    const source = this.rows().find((row) => row.root === root && row.scope === scope) ?? {
      root,
      identity,
      id: randomId('src'),
      scope,
      offline: 0,
      warning: null,
      added: 0,
    }
    if (source.identity !== identity) throw new Error(copyOf(sourceCopy).mismatch)
    const allowed = range(selection.scope)
    for (const rel of selection.selected) {
      if (
        projectRelPath(root, rel) !== rel ||
        !allowed.include(rel) ||
        !isMediaExtension(extensionOf(rel)) ||
        rel.split('/').some((part, i, parts) => ignoredEntry(part, i < parts.length - 1))
      )
        throw new Error(copyOf(sourceCopy).invalid)
    }
    await this.scan(source, job, signal, { selected: new Set(selection.selected) })
  }
  async #read(root: string, rel: string, signal: AbortSignal, job: ImportJob) {
    const opened = await openProjectFile(root, rel)
    try {
      const stamp = fingerprint(opened.opened)
      if (!opened.opened.size || !(await settled(opened, signal))) throw new Error(copyOf(sourceCopy).changed)
      const hash = await hashing(opened.stream(), signal, (count) => {
        job.bytesDone += count
        this.importer.progress()
      })
      if (
        fingerprint(await opened.now()) !== stamp ||
        fingerprint(await lstat(opened.file, { bigint: true })) !== stamp ||
        (await realpath(opened.file)) !== opened.file
      )
        throw new Error(copyOf(sourceCopy).changed)
      return { hash, rel, size: Number(opened.opened.size), stamp }
    } finally {
      await opened.close()
    }
  }
  #record(source: Source, found: Found, job: ImportJob) {
    const { hash, rel, size, stamp } = found
    const folderPath = `${path.basename(source.root)}/${rel}`
    const name = path.basename(rel)
    const ext = extensionOf(name)
    let record = this.library.byHash(hash)
    const location = { source: source.id, root: source.root, path: folderPath }
    if (!record) {
      const media = IMAGE_EXTENSIONS.includes(ext) ? 'image' : AUDIO_EXTENSIONS.includes(ext) ? 'audio' : 'video'
      const kind = media === 'video' ? 'footage' : media
      const now = Date.now()
      record = {
        id: newAssetId(now),
        name: cleanName(name),
        size,
        hash,
        media,
        kind,
        guessedKind: kind,
        ext,
        fileKey: fileKeyFor(hash, ext),
        mimeType: mimeOf(ext),
        preservation: 'external',
        duration: null,
        width: null,
        height: null,
        info: EMPTY_INFO,
        sourcePath: null,
        folderPath,
        projectId: null,
        uploadedAt: now,
        updatedAt: now,
      }
      this.library.insert(record, location)
      job.imported.push({ id: record.id, name })
    } else {
      this.library.rememberLocation(record.id, location)
      job.skipped.push({ path: rel, kind: 'duplicate', reason: copyOf(importerCopy).duplicate(record.name) })
    }
    this.db
      .prepare(
        "UPDATE asset_locations SET fingerprint=?,root_identity=?,directories=?,state='online',candidate=NULL,candidate_identity=NULL WHERE source=? AND path=? AND asset_id=?",
      )
      .run(stamp, source.identity, found.directories, source.id, folderPath, record.id)
    for (const { folder, project_id } of this.db
      .prepare('SELECT * FROM source_projects WHERE source=?')
      .all(source.id)) {
      if (under(rel, String(folder))) this.library.linkProject(record.id, String(project_id), true, true)
    }
  }
  async scan(
    source: Source,
    job: ImportJob,
    signal: AbortSignal,
    options: { selected?: Set<string>; relocate?: string; accept?: Acceptance; dirty?: Set<string> } = {},
  ) {
    const { selected, relocate, accept, dirty } = options
    const target = await this.root(relocate ?? source.root).catch(() => null)
    if (!target || (!relocate && (target.identity !== source.identity || target.root !== source.root))) {
      if (!relocate) {
        this.unwatch(source.id)
        const warning = target ? storeWarning({ reason: 'mismatch' }) : null
        const offline = this.db
          .prepare('UPDATE linked_sources SET offline=1,warning=? WHERE id=? AND (offline=0 OR warning IS NOT ?)')
          .run(warning, source.id, warning)
        if (offline.changes) this.library.sourceChanged()
      }
      throw new Error(target ? copyOf(sourceCopy).mismatch : copyOf(sourceCopy).unavailable)
    }
    const { root } = target
    const old = this.entries(source.id)
    const previous = new Map(old.map((e) => [e.path.slice(e.path.indexOf('/') + 1), e]))
    const archived = new Set(
      this.db
        .prepare("SELECT path FROM asset_locations WHERE source=? AND state='archived'")
        .all(source.id)
        .map((r) => String(r.path).split('/').slice(1).join('/')),
    )
    const scope: SourceScope = JSON.parse(source.scope)
    const allowed = range(scope)
    const touched = (rel: string) => !dirty || [...dirty].some((key) => under(rel, key) || under(key, rel))
    const dirs = new Set<string>()
    const initial = selected ? range({ files: [...selected], trees: [], top: false }) : null
    const scan = await scanDirectory(root, undefined, undefined, signal, {
      include: (rel) => touched(rel) && allowed.include(rel) && (!initial || initial.include(rel)),
      descend: (rel) => allowed.descend(rel) && (!initial || initial.descend(rel)),
      directory: (rel) => {
        dirs.add(rel)
        if (!selected && !relocate) this.#watch(source, rel)
      },
    })
    signal.throwIfAborted()
    if (scan.more) throw new Error(copyOf(scanCopy).limit)
    const files = scan.files.filter((f) => (!selected || selected.has(f.rel)) && !archived.has(f.rel))
    const seen = new Set(files.map((f) => f.rel))
    const errors = new Set(scan.skipped.filter((s) => s.kind === 'problem').map((s) => s.path))
    job.skipped.push(...scan.skipped)
    if (selected)
      for (const rel of selected)
        if (!seen.has(rel) && !archived.has(rel))
          job.skipped.push({ kind: 'problem', path: rel, reason: copyOf(importerCopy).fileMissing })
    job.state = 'importing'
    job.found += files.length
    job.bytesTotal += files.reduce((n, f) => n + f.size, 0)
    const identities = new Map([['', target.identity]])
    const directories = async (rel: string) => {
      const keys: string[] = []
      for (let dir = rel; dir; ) {
        dir = dir.slice(0, Math.max(0, dir.lastIndexOf('/')))
        if (keys.length && !allowed.covered(dir)) break
        let key = identities.get(dir)
        if (!key) {
          const info = await lstat(path.join(root, dir), { bigint: true })
          if (!info.isDirectory()) throw new Error(copyOf(sourceCopy).changed)
          key = identity(info)
          identities.set(dir, key)
        }
        keys.push(key)
      }
      return JSON.stringify({ keys, recursive: allowed.covered(rel) })
    }
    const found: Found[] = []
    const retry: string[] = []
    for (const file of files) {
      signal.throwIfAborted()
      const { rel } = file
      job.current = rel
      const prev = previous.get(rel)
      try {
        if (
          !relocate &&
          prev?.state === 'online' &&
          prev.fingerprint === fingerprint(await lstat(file.file, { bigint: true }))
        ) {
          job.bytesDone += file.size
        } else {
          const item = await this.#read(root, rel, signal, job)
          if (prev || selected || !this.library.projectCopy(file.file, item.stamp))
            found.push({ ...item, directories: await directories(rel) })
        }
      } catch (error) {
        signal.throwIfAborted()
        errors.add(rel)
        job.skipped.push({ path: rel, kind: 'problem', reason: errorText(error) })
        if ((error as Error).message === copyOf(sourceCopy).changed) {
          if (file.size) retry.push(rel)
        }
      }
      job.processed++
      this.importer.progress()
    }
    const byRel = new Map(found.map((item) => [item.rel, item]))
    if (
      relocate &&
      (!old.length ||
        [...previous].some(([rel, e]) => {
          const current = byRel.get(rel)
          return !current || (target.identity !== source.identity && current.hash !== (e.candidate ?? e.hash))
        }))
    )
      throw new Error(copyOf(sourceCopy).mismatch)
    if (accept && byRel.get(accept.path)?.hash !== accept.hash) throw new Error(copyOf(sourceCopy).stale)
    if (identity(await lstat(root, { bigint: true })) !== target.identity || (await realpath(root)) !== root)
      throw new Error(copyOf(sourceCopy).mismatch)
    signal.throwIfAborted()
    if (selected && !found.length && !old.length) throw new Error(copyOf(sourceCopy).invalid)
    if (relocate) this.unwatch(source.id)
    const next = { ...source, ...target }
    const moves = new Map<string, Found | null>()
    for (const item of byRel.values()) {
      if (previous.has(item.rel)) continue
      const key = `${item.hash}:${item.stamp.split(':')[0]}`
      moves.set(key, moves.has(key) ? null : item)
    }
    const pending = dirty
      ? (readWarning(source.warning)?.paths ?? []).filter((rel) => rel !== '.' && !touched(rel))
      : []
    const paths = [...new Set([...errors, ...pending])].slice(0, WARNING_PATHS_KEPT)
    const unwatched = [...(this.#blind.get(source.id) ?? [])].some((dir) => dirs.has(dir))
    const warning = paths.length
      ? storeWarning({ reason: 'unavailable', paths })
      : unwatched
        ? storeWarning({ reason: 'watch' })
        : null
    const written = () => Number(this.db.prepare('SELECT total_changes() AS n').get()?.n)
    await this.library.together(async () =>
      transaction(this.db, () => {
        const before = written()
        this.db
          .prepare(`INSERT INTO linked_sources(id,root,identity,scope,warning) VALUES(?,?,?,?,?)
 ON CONFLICT(id) DO UPDATE SET root=excluded.root,identity=excluded.identity,offline=0,warning=excluded.warning
 WHERE offline<>0 OR root IS NOT excluded.root OR identity IS NOT excluded.identity OR warning IS NOT excluded.warning`)
          .run(source.id, root, target.identity, source.scope, warning)
        if (job.projectId) this.follow(source.id, '', job.projectId)
        if (relocate) {
          const name = path.basename(root)
          if (target.identity !== source.identity) {
            this.db
              .prepare(`INSERT OR IGNORE INTO asset_locations
              (asset_id,source,root,path,root_identity,directories,fingerprint,state,candidate_identity)
              SELECT asset_id,?,root,path,root_identity,directories,fingerprint,'previous',candidate_identity FROM asset_locations
              WHERE source=? AND state NOT IN ('archived','previous')`)
              .run(`${source.id}:${source.identity}`, source.id)
          }
          this.db
            .prepare(
              "UPDATE assets SET folder_path=?||substr(folder_path,instr(folder_path,'/')) WHERE EXISTS (SELECT 1 FROM asset_locations l WHERE source=? AND asset_id=assets.id AND path=assets.folder_path AND state NOT IN ('archived','previous'))",
            )
            .run(name, source.id)
          this.db
            .prepare(
              "UPDATE asset_locations SET root=?,root_identity=?,path=?||substr(path,instr(path,'/')) WHERE source=? AND state NOT IN ('archived','previous')",
            )
            .run(root, target.identity, name, source.id)
        }
        const change = this.db.prepare(
          'UPDATE asset_locations SET state=?1 WHERE source=?2 AND asset_id=?3 AND path=?4 AND state IS NOT ?1',
        )
        const moved = new Set<string>()
        for (const [rel, e] of previous) {
          const match = moves.get(`${e.hash}:${e.fingerprint.split(':')[0]}`)
          if ((!touched(rel) && !(e.state === 'missing' && match)) || (selected && !selected.has(rel))) continue
          const item = byRel.get(rel)
          const filePath = `${path.basename(root)}/${rel}`
          if (errors.has(rel) || (!seen.has(rel) && [...errors].some((key) => key === '.' || under(rel, key))))
            change.run('unreadable', source.id, e.asset_id, filePath)
          else if (!seen.has(rel)) {
            if (match && !moved.has(match.rel)) {
              const newPath = `${path.basename(root)}/${match.rel}`
              this.db
                .prepare('DELETE FROM asset_locations WHERE source=? AND path=? AND asset_id=?')
                .run(source.id, filePath, e.asset_id)
              this.db
                .prepare('UPDATE assets SET folder_path=? WHERE id=? AND folder_path=?')
                .run(newPath, e.asset_id, e.path)
              moved.add(match.rel)
            } else change.run('missing', source.id, e.asset_id, filePath)
          } else if (item && item.hash !== e.hash) {
            if (accept?.path === rel && accept.hash === item.hash)
              this.db
                .prepare(
                  "UPDATE asset_locations SET state='previous',candidate=NULL,candidate_identity=NULL WHERE source=? AND asset_id=? AND path=?",
                )
                .run(source.id, e.asset_id, filePath)
            else {
              this.db
                .prepare(
                  `UPDATE asset_locations SET state='changed',candidate=?1,candidate_identity=?2,directories=?3 WHERE source=?4 AND asset_id=?5 AND path=?6
                  AND (state IS NOT 'changed' OR candidate IS NOT ?1 OR candidate_identity IS NOT ?2 OR directories IS NOT ?3)`,
                )
                .run(item.hash, item.stamp.split(':')[0], item.directories, source.id, e.asset_id, filePath)
              byRel.delete(rel)
            }
          } else if (!item && selected && job.projectId) this.library.linkProject(e.asset_id, job.projectId, true, true)
        }
        let added = 0
        for (const item of byRel.values()) {
          const prev = previous.get(item.rel)
          if (!moved.has(item.rel) && (!prev || prev.hash !== item.hash)) added++
          if (!prev || prev.hash !== item.hash) this.#record(next, item, job)
          else
            this.db
              .prepare(
                "UPDATE asset_locations SET state='online',candidate=NULL,candidate_identity=NULL,fingerprint=?,directories=? WHERE source=? AND asset_id=? AND path=?",
              )
              .run(item.stamp, item.directories, source.id, prev.asset_id, `${path.basename(root)}/${item.rel}`)
        }
        if (added || !dirty)
          this.db.prepare('UPDATE linked_sources SET added=?1 WHERE id=?2 AND added<>?1').run(added, source.id)
        if (written() !== before) this.library.sourceChanged()
      }),
    )
    if (!dirty && !selected) {
      const watchers = this.#watchers.get(source.id)
      if (watchers)
        for (const [dir, watcher] of watchers)
          if (!dirs.has(dir)) {
            watcher.close()
            watchers.delete(dir)
          }
    }
    for (const dir of dirs) this.#watch(next, dir)
    if (selected) this.queue(source.id, '')
    else for (const rel of retry) this.queue(source.id, rel)
  }
  follow(id: string, folder: string, project: string) {
    this.db.prepare('INSERT OR IGNORE INTO source_projects VALUES(?,?,?)').run(id, folder, project)
  }
  #watch(source: Source, rel: string) {
    if (this.#closed) return
    const watchers = this.#watchers.get(source.id) ?? new Map<string, FSWatcher>()
    this.#watchers.set(source.id, watchers)
    if (watchers.has(rel)) return
    const failed = () => {
      watchers.get(rel)?.close()
      watchers.delete(rel)
      const blind = this.#blind.get(source.id) ?? new Set<string>()
      this.#blind.set(source.id, blind.add(rel))
      const warned = this.db
        .prepare('UPDATE linked_sources SET warning=? WHERE id=? AND warning IS NULL')
        .run(storeWarning({ reason: 'watch' }), source.id)
      if (warned.changes) this.library.sourceChanged()
    }
    try {
      const watcher = watch(path.join(source.root, rel), { persistent: false }, (_, file) => {
        const changed = [rel, file].filter(Boolean).join('/')
        if (watchers.has(changed)) {
          watchers.get(changed)?.close()
          watchers.delete(changed)
        }
        this.queue(source.id, changed)
      })
      watchers.set(rel, watcher)
      this.#blind.get(source.id)?.delete(rel)
      watcher.on('error', failed)
    } catch {
      failed()
    }
  }
  unwatch(id: string) {
    for (const watcher of this.#watchers.get(id)?.values() ?? []) watcher.close()
    this.#watchers.delete(id)
    this.#dirty.delete(id)
    this.#blind.delete(id)
  }
  queue(id: string, rel: string) {
    if (this.#closed) return
    const set = this.#dirty.get(id) ?? new Set<string>()
    set.add(rel)
    this.#dirty.set(id, set)
    this.#schedule()
  }
  #schedule() {
    if (this.#closed || this.#timer) return
    this.#timer = setTimeout(() => {
      this.#timer = undefined
      if (!this.importer.running) {
        const item = this.#dirty.entries().next().value
        if (item) {
          const [id, changes] = item
          this.#dirty.delete(id)
          const source = this.get(id)
          if (source)
            this.importer.startWork(
              source.root,
              null,
              'scan',
              async (job, signal) => {
                job.seen = true
                await this.scan(source, job, signal, {
                  dirty: changes.has('') || changes.size > 64 ? undefined : changes,
                })
                job.state = 'done'
              },
              true,
            )
        }
      }
      if (this.#dirty.size) this.#schedule()
    }, 1250)
    this.#timer.unref()
  }
  #poll?: NodeJS.Timeout
  start() {
    for (const row of this.rows()) this.queue(row.id, '')
    this.#poll = setInterval(() => {
      for (const row of this.rows())
        void lstat(row.root, { bigint: true })
          .catch(() => null)
          .then((info) => {
            if ((!!info && identity(info) === row.identity) === !!row.offline) this.queue(row.id, '')
          })
    }, 6000)
    this.#poll.unref()
  }
  close() {
    this.#closed = true
    clearTimeout(this.#timer)
    clearInterval(this.#poll)
    for (const id of this.#watchers.keys()) this.unwatch(id)
  }
}
