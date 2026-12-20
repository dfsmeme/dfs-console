import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { copyOf, REMOTE_THREAD_PREFIX } from '@dfs/contracts'
import type { PluginTurnChange, PluginTurnUndone, RemoteScope, TurnFile } from '../../shared/api.ts'
import { remoteCopy } from '../copy/remote.ts'
import type { Database } from '../db.ts'
import type { PluginTurnReport, PluginTurnSource } from '../plugins/turn-undo.ts'
import { isInside } from '../projects.ts'
import { fileHash, RemoteError, relativeParts } from './files.ts'

const say = () => copyOf(remoteCopy)

export const ABSENT = 'absent'
export const WRITE_WAIT_MS = 20_000
export const WRITE_BYTE_LIMIT = 4 * 1024 * 1024
export const OP_KEEP_MS = 7 * 24 * 60 * 60 * 1000
export const TURN_KEEP_MS = 30 * 24 * 60 * 60 * 1000
const LOCKED_ANYWHERE = new Set(['.git', 'node_modules'])
const LOCKED_TOP = new Set(['.dfs', '.vscode', '.idea', '.claude', '.codex', '.cursor', '.husky'])
const LOCKED_FILES = new Set(['.npmrc', '.yarnrc', '.yarnrc.yml', '.pnpmfile.cjs', '.envrc'])
const LOCKED_CONFIG = /^(remotion|hyperframes)\.config\.[a-z]+$/
const WINDOWS_DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/
const KEEP_FILE = 'needs-confirm'
const BUSY_POLL_MS = 250

export interface RemoteTurnKey {
  peerId: string
  projectId: string
  session: string
  turn: string
}

export interface StoredOp {
  state: 'running' | 'unfinished' | 'done' | 'not-started'
  ok: boolean
  result: unknown
  code: string | null
  error: string | null
}

interface OpRow {
  check_info: string | null
  digest: string
  state: 'running' | 'done'
  ok: number
  result: string | null
  code: string | null
  error: string | null
}

interface WriteRow {
  path: string
  before_hash: string | null
  after_hash: string
}

interface TurnFileWrites {
  path: string
  created: boolean
  last: string
  uncertain?: boolean
  writes: WriteRow[]
}

export interface RemoteTurnChanges {
  files: TurnFile[]
  plugins: PluginTurnChange[]
  undone: boolean
}

export type RemoteUndoResult =
  | { ok: true; paths: string[]; kept: string[]; plugins: PluginTurnUndone[] }
  | {
      ok: false
      error: string
      confirm?: { plugin: string; name: PluginTurnUndone['name']; items: string[] }[]
    }

export type OpCheck =
  | { kind: 'file'; root: string; projectId: string; session: string; turn: string }
  | { kind: 'plugin'; plugin: string; tool: string; scope?: RemoteScope }

interface FilePlan {
  path: string
  before: string
  after: string
  lastWriteId?: number
  staged?: string
  original?: string
  result: unknown
}

type StoredCheck = OpCheck & { plan?: FilePlan }

export interface WritesDeps {
  db: Database
  dir: string
  name: () => string
  now?: () => number
  pluginTurns?: PluginTurnSource | null
  localWriter?: (projectId: string) => string | null
  waitMs?: number
  activity?: () => () => void
}

export function digestOf(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

export function pluginThreadKey(peerId: string, session: string) {
  return `${REMOTE_THREAD_PREFIX}${peerId}:${session}`
}

function lockKey(part: string) {
  return part
    .normalize('NFKC')
    .toUpperCase()
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[. ]+$/, '')
}

export function lockedPart(parts: readonly string[], platform: NodeJS.Platform = process.platform) {
  for (const [index, part] of parts.entries()) {
    const key = lockKey(part)
    if (platform === 'win32' && (part.includes(':') || /~\d+$/.test(part) || WINDOWS_DEVICE.test(key))) return part
    if (LOCKED_ANYWHERE.has(key) || (index === 0 && LOCKED_TOP.has(key))) return part
    if (index === parts.length - 1 && (LOCKED_FILES.has(key) || LOCKED_CONFIG.test(key))) return part
  }
  return null
}

function writableParts(input: unknown, machine: string) {
  const parts = relativeParts(input)
  if (!parts.length) throw new RemoteError('bad-path', say().badPath)
  const locked = lockedPart(parts)
  if (locked !== null) throw new RemoteError('locked-path', say().lockedPath(machine))
  return parts
}

function resolveWritable(root: string, input: unknown, machine: string) {
  const parts = writableParts(input, machine)
  let rootReal: string
  try {
    rootReal = realpathSync(root)
  } catch {
    throw new RemoteError('not-found', say().notFound)
  }
  let ancestor = rootReal
  let depth = 0
  for (; depth < parts.length - 1; depth++) {
    const next = join(ancestor, parts[depth])
    if (!existsSync(next)) break
    const real = realpathSync(next)
    if (!isInside(real, rootReal)) throw new RemoteError('outside', say().outside)
    if (!statSync(real).isDirectory()) throw new RemoteError('not-directory', say().notDirectory)
    ancestor = real
  }
  const full = join(ancestor, ...parts.slice(depth))
  const real = relative(
    realpathSync.native(rootReal),
    join(realpathSync.native(ancestor), ...parts.slice(depth)),
  ).split(sep)
  const lockedReal = lockedPart(real)
  if (lockedReal !== null) throw new RemoteError('locked-path', say().lockedPath(machine))
  const stat = lstatSync(full, { bigint: true, throwIfNoEntry: false })
  if (stat?.isSymbolicLink()) throw new RemoteError('outside', say().linkNotWritable)
  if (stat && !stat.isFile()) throw new RemoteError('not-file', say().notFile)
  const original = stat ? [stat.dev, stat.ino, stat.mtimeNs, stat.ctimeNs].join(':') : ABSENT
  return { full, path: parts.join('/'), exists: !!stat, original }
}

function readCurrent(full: string, exists: boolean) {
  if (!exists) return { buffer: null, hash: ABSENT }
  const buffer = readFileSync(full)
  return { buffer, hash: fileHash(buffer) }
}

function writeAtomic(full: string, content: Buffer, prepared?: (name: string) => void) {
  mkdirSync(dirname(full), { recursive: true })
  const name = `.dfs-remote-${randomBytes(6).toString('hex')}.tmp`
  const temp = join(dirname(full), name)
  let mode: number | undefined
  try {
    mode = statSync(full).mode & 0o777
  } catch {}
  writeFileSync(temp, content, { mode, flag: 'wx' })
  try {
    prepared?.(name)
    renameSync(temp, full)
  } catch (error) {
    rmSync(temp, { force: true })
    throw error
  }
}

function applyEdits(text: string, edits: unknown) {
  if (!Array.isArray(edits) || !edits.length) throw new RemoteError('bad-args', say().badArgs)
  let next = text
  edits.forEach((edit, index) => {
    const oldText = (edit as { old_text?: unknown })?.old_text
    const newText = (edit as { new_text?: unknown })?.new_text
    if (typeof oldText !== 'string' || typeof newText !== 'string' || oldText === '')
      throw new RemoteError('bad-args', say().badArgs)
    const first = next.indexOf(oldText)
    if (first < 0) throw new RemoteError('patch-mismatch', say().patchMissing(index + 1))
    if (next.indexOf(oldText, first + 1) >= 0) throw new RemoteError('patch-mismatch', say().patchAmbiguous(index + 1))
    next = next.slice(0, first) + newText + next.slice(first + oldText.length)
  })
  return next
}

export class RemoteWrites {
  readonly #deps: WritesDeps
  readonly #locks = new Map<string, Promise<unknown>>()
  readonly #holders = new Map<string, string>()
  readonly #running = new Map<string, Promise<unknown>>()

  constructor(deps: WritesDeps) {
    this.#deps = deps
    mkdirSync(this.#blobs, { recursive: true, mode: 0o700 })
    this.#reconcile()
    this.#prune()
  }

  get #now() {
    return (this.#deps.now ?? Date.now)()
  }

  get #blobs() {
    return join(this.#deps.dir, 'blobs')
  }

  #prune() {
    const now = this.#now
    this.#deps.db.prepare('DELETE FROM remote_ops WHERE created_at < ?').run(now - OP_KEEP_MS)
    this.#deps.db.prepare('DELETE FROM remote_turn_writes WHERE at < ?').run(now - TURN_KEEP_MS)
    this.#deps.db.prepare('DELETE FROM remote_turn_undone WHERE at < ?').run(now - TURN_KEEP_MS)
    const used = new Set<string>()
    for (const row of this.#deps.db
      .prepare('SELECT before_hash, after_hash FROM remote_turn_writes')
      .all() as unknown as { before_hash: string | null; after_hash: string | null }[]) {
      if (row.before_hash) used.add(row.before_hash)
      if (row.after_hash && row.after_hash !== KEEP_FILE) used.add(row.after_hash)
    }
    for (const name of readdirSync(this.#blobs)) if (!used.has(name)) rmSync(join(this.#blobs, name), { force: true })
  }

  #keepBlob(hash: string, buffer: Buffer) {
    const path = join(this.#blobs, hash)
    if (!existsSync(path)) writeFileSync(path, buffer, { mode: 0o600 })
  }

  #blob(hash: string | null) {
    if (!hash || hash === ABSENT) return null
    try {
      return readFileSync(join(this.#blobs, hash))
    } catch {
      return null
    }
  }

  lookup(peerId: string, opId: string, owner?: string, requireScope?: (scope: RemoteScope) => void): StoredOp | null {
    const row = this.#deps.db
      .prepare(
        'SELECT check_info, digest, state, ok, result, code, error FROM remote_ops WHERE peer_id = ? AND op_id = ? AND (? IS NULL OR owner = ?)',
      )
      .get(peerId, opId, owner ?? null, owner ?? null) as OpRow | undefined
    if (!row) return null
    if (requireScope) {
      const check: StoredCheck | null = row.check_info ? JSON.parse(row.check_info) : null
      if (!check) throw new RemoteError('op-unfinished', say().opUnfinished)
      requireScope(check.kind === 'plugin' ? (check.scope ?? 'edit') : 'edit')
    }
    return {
      state:
        row.code === 'paused'
          ? 'not-started'
          : row.state === 'running' && !this.#running.has(`${peerId}\n${opId}`)
            ? 'unfinished'
            : row.state,
      ok: row.ok === 1,
      result: row.result === null ? null : JSON.parse(row.result),
      code: row.code,
      error: row.error,
    }
  }

  #reconcile() {
    const rows = this.#deps.db
      .prepare("SELECT peer_id, op_id, check_info FROM remote_ops WHERE state = 'running'")
      .all() as unknown as { peer_id: string; op_id: string; check_info: string | null }[]
    for (const row of rows) {
      let check: StoredCheck | null = null
      try {
        check = row.check_info ? (JSON.parse(row.check_info) as StoredCheck) : null
      } catch {}
      const settle = this.#settle(row.peer_id, check)
      if ('redo' in settle) {
        this.#deps.db
          .prepare("UPDATE remote_ops SET state='done', code='paused' WHERE peer_id = ? AND op_id = ?")
          .run(row.peer_id, row.op_id)
        if (settle.redo) {
          try {
            rmSync(settle.redo, { force: true })
          } catch {}
        }
      } else if (settle.ok) {
        this.#deps.db
          .prepare("UPDATE remote_ops SET state = 'done', ok = 1, result = ? WHERE peer_id = ? AND op_id = ?")
          .run(JSON.stringify(settle.result ?? null), row.peer_id, row.op_id)
      } else {
        this.#deps.db
          .prepare(
            "UPDATE remote_ops SET state = 'done', ok = 0, code = 'needs-confirm', error = ? WHERE peer_id = ? AND op_id = ?",
          )
          .run(settle.error, row.peer_id, row.op_id)
      }
    }
  }

  #settle(
    peerId: string,
    check: StoredCheck | null,
  ): { redo: string | null } | { ok: true; result: unknown } | { ok: false; error: string } {
    if (!check) return { ok: false, error: say().opNeedsConfirm(this.#deps.name()) }
    if (check.kind === 'plugin')
      return {
        ok: false,
        error:
          check.plugin === 'editor' && check.tool === 'render'
            ? say().opRenderUnknown(this.#deps.name())
            : say().opPluginUnknown(this.#deps.name(), `${check.plugin}/${check.tool}`),
      }
    const plan = check.plan
    if (!plan) return { redo: null }
    const key = { peerId, projectId: check.projectId, session: check.session, turn: check.turn }
    const scope = [peerId, key.projectId, key.session, key.turn, plan.path]
    const last = this.#deps.db
      .prepare(
        'SELECT id, before_hash, after_hash FROM remote_turn_writes WHERE peer_id = ? AND project_id = ? AND session = ? AND turn = ? AND path = ? ORDER BY id DESC LIMIT 1',
      )
      .get(...scope) as { id: number; before_hash: string | null; after_hash: string } | undefined
    const needsConfirmation = () => {
      if (last && last.after_hash !== KEEP_FILE) this.#record(key, plan.path, ABSENT, KEEP_FILE)
      return { ok: false, error: say().opFileUnknown(this.#deps.name(), plan.path) } as const
    }
    const newer = last && (plan.lastWriteId === undefined || last.id > plan.lastWriteId)
    if (newer && last.after_hash === KEEP_FILE) return needsConfirmation()
    let current: string
    try {
      const target = resolveWritable(check.root, plan.path, this.#deps.name())
      current = readCurrent(target.full, target.exists).hash
      if (plan.staged && /^\.dfs-remote-[a-f0-9]{12}\.tmp$/.test(plan.staged)) {
        const temp = join(dirname(target.full), plan.staged)
        const staged = lstatSync(temp, { throwIfNoEntry: false })
        if (staged) {
          if (
            current === plan.before &&
            target.original === plan.original &&
            !newer &&
            staged.isFile() &&
            staged.size <= WRITE_BYTE_LIMIT &&
            fileHash(readFileSync(temp)) === plan.after
          )
            return { redo: temp }
          return needsConfirmation()
        }
      }
    } catch {
      return needsConfirmation()
    }
    if (current !== plan.after) return needsConfirmation()
    const recorded =
      newer &&
      (last.before_hash ?? ABSENT) === plan.before &&
      last.after_hash === plan.after &&
      (plan.lastWriteId !== undefined || this.#legacyRecorded(scope, plan))
    if (!recorded) this.#record(key, plan.path, plan.before, plan.after)
    return { ok: true, result: plan.result }
  }

  #legacyRecorded(scope: string[], plan: FilePlan) {
    const { records, completed } = this.#deps.db
      .prepare(`SELECT
        (SELECT count(*) FROM remote_turn_writes
         WHERE peer_id = ? AND project_id = ? AND session = ? AND turn = ? AND path = ?
           AND before_hash IS ? AND after_hash = ?) AS records,
        (SELECT count(*) FROM remote_ops
         WHERE peer_id = ? AND state = 'done' AND ok = 1 AND json_valid(check_info)
           AND check_info ->> 'kind' = 'file' AND check_info ->> 'projectId' = ?
           AND check_info ->> 'session' = ? AND check_info ->> 'turn' = ?
           AND check_info ->> '$.plan.path' = ? AND check_info ->> '$.plan.before' = ?
           AND check_info ->> '$.plan.after' = ?) AS completed`)
      .get(...scope, plan.before === ABSENT ? null : plan.before, plan.after, ...scope, plan.before, plan.after) as {
      records: number
      completed: number
    }
    return records > completed
  }

  #replace(
    key: RemoteTurnKey,
    opId: unknown,
    target: ReturnType<typeof resolveWritable>,
    current: ReturnType<typeof readCurrent>,
    content: Buffer,
    result: { sha256: string },
  ) {
    if (current.buffer) this.#keepBlob(current.hash, current.buffer)
    this.#keepBlob(result.sha256, content)
    writeAtomic(target.full, content, (staged) => {
      if (typeof opId !== 'string') return
      const plan = {
        path: target.path,
        before: current.hash,
        after: result.sha256,
        result,
        staged,
        original: target.original,
      }
      this.#deps.db
        .prepare(`UPDATE remote_ops SET check_info = json_set(check_info, '$.plan',
          json_set(?, '$.lastWriteId', (SELECT coalesce(max(id), 0) FROM remote_turn_writes)))
          WHERE peer_id = ? AND op_id = ? AND check_info ->> 'kind' = 'file'`)
        .run(JSON.stringify(plan), key.peerId, opId)
    })
    this.#record(key, target.path, current.hash, result.sha256)
  }

  async once(
    peerId: string,
    opId: unknown,
    digest: string,
    run: () => Promise<unknown>,
    check: OpCheck | null = null,
    owner: string | null = null,
  ): Promise<unknown> {
    if (typeof opId !== 'string' || !/^[A-Za-z0-9_-]{8,80}$/.test(opId))
      throw new RemoteError('bad-op-id', say().badOpId)
    const key = `${peerId}\n${opId}`
    const inserted = this.#deps.db
      .prepare(
        "INSERT INTO remote_ops (peer_id, op_id, digest, state, ok, check_info, created_at, owner) VALUES (?, ?, ?, 'running', 0, ?, ?, ?) ON CONFLICT DO UPDATE SET state = 'running', code = NULL, check_info = excluded.check_info WHERE code = 'paused' AND digest = excluded.digest AND owner IS excluded.owner RETURNING op_id",
      )
      .get(peerId, opId, digest, check ? JSON.stringify(check) : null, this.#now, owner)
    if (!inserted) {
      const row = this.#deps.db
        .prepare('SELECT digest, owner FROM remote_ops WHERE peer_id = ? AND op_id = ?')
        .get(peerId, opId) as { digest: string; owner: string | null }
      if (row.digest !== digest || row.owner !== owner) throw new RemoteError('op-reused', say().opReused)
      const live = this.#running.get(key)
      if (live) return live
      const stored = this.lookup(peerId, opId) as StoredOp
      if (stored.state !== 'done') throw new RemoteError('op-unfinished', say().opUnfinished)
      if (!stored.ok) throw new RemoteError(stored.code ?? 'failed', stored.error ?? '')
      return stored.result
    }
    const work = (async () => {
      await Promise.resolve()
      const finished = this.#deps.activity?.()
      try {
        const result = await run()
        this.#deps.db
          .prepare("UPDATE remote_ops SET state = 'done', ok = 1, result = ? WHERE peer_id = ? AND op_id = ?")
          .run(JSON.stringify(result ?? null), peerId, opId)
        return result
      } catch (error) {
        const known = error instanceof RemoteError
        if (known && error.code === 'paused') {
          this.#deps.db
            .prepare("UPDATE remote_ops SET state='done', code='paused' WHERE peer_id = ? AND op_id = ?")
            .run(peerId, opId)
          throw error
        }
        this.#deps.db
          .prepare("UPDATE remote_ops SET state = 'done', ok = 0, code = ?, error = ? WHERE peer_id = ? AND op_id = ?")
          .run(known ? error.code : 'failed', (error as Error).message.slice(0, 2000), peerId, opId)
        throw error
      } finally {
        this.#running.delete(key)
        finished?.()
      }
    })()
    this.#running.set(key, work)
    return work
  }

  async exclusive<T>(
    projectId: string,
    holder: string,
    run: () => Promise<T> | T,
    gone?: AbortSignal,
    recheck?: () => void,
  ): Promise<T> {
    const deadline = this.#now + (this.#deps.waitMs ?? WRITE_WAIT_MS)
    const previous = this.#locks.get(projectId) ?? Promise.resolve()
    let release = () => {}
    const mine = new Promise<void>((resolve) => {
      release = resolve
    })
    const chained = previous.then(() => mine)
    this.#locks.set(projectId, chained)
    let acquired = false
    const check = () => {
      if (gone?.aborted) throw new RemoteError('paused', say().pausedOffline(this.#deps.name()))
      recheck?.()
    }
    try {
      check()
      await new Promise<void>((resolve, reject) => {
        const timer = setInterval(() => {
          try {
            check()
            if (this.#now >= deadline)
              throw new RemoteError('busy', say().writerBusy(this.#holders.get(projectId) ?? say().anotherWriter))
          } catch (error) {
            clearInterval(timer)
            reject(error)
          }
        }, BUSY_POLL_MS)
        previous.then(() => {
          clearInterval(timer)
          resolve()
        })
      })
      for (;;) {
        check()
        const local = this.#deps.localWriter?.(projectId) ?? null
        if (!local) break
        if (this.#now >= deadline) throw new RemoteError('busy', say().writerBusy(say().localSession(local)))
        await new Promise((resolve) => setTimeout(resolve, BUSY_POLL_MS))
      }
      this.#holders.set(projectId, holder)
      acquired = true
      return await run()
    } finally {
      if (acquired) this.#holders.delete(projectId)
      release()
      void chained.then(() => {
        if (this.#locks.get(projectId) === chained) this.#locks.delete(projectId)
      })
    }
  }

  holder(projectId: string) {
    return this.#holders.get(projectId) ?? null
  }

  #record(key: RemoteTurnKey, path: string, before: string, after: string) {
    this.#deps.db
      .prepare(
        'INSERT INTO remote_turn_writes (peer_id, project_id, session, turn, path, before_hash, after_hash, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(key.peerId, key.projectId, key.session, key.turn, path, before === ABSENT ? null : before, after, this.#now)
  }

  write(
    root: string,
    key: RemoteTurnKey,
    args: { opId?: unknown; path?: unknown; content?: unknown; expect?: unknown },
  ) {
    if (typeof args.content !== 'string') throw new RemoteError('bad-args', say().badArgs)
    const content = Buffer.from(args.content, 'utf8')
    if (content.length > WRITE_BYTE_LIMIT) throw new RemoteError('too-large', say().writeTooLarge)
    const target = resolveWritable(root, args.path, this.#deps.name())
    const current = readCurrent(target.full, target.exists)
    this.#expect(args.expect, current.hash)
    const result = { path: target.path, sha256: fileHash(content), created: !target.exists }
    this.#replace(key, args.opId, target, current, content, result)
    return result
  }

  patch(root: string, key: RemoteTurnKey, args: { opId?: unknown; path?: unknown; edits?: unknown; expect?: unknown }) {
    const target = resolveWritable(root, args.path, this.#deps.name())
    if (!target.exists) throw new RemoteError('not-found', say().notFound)
    const current = readCurrent(target.full, true)
    this.#expect(args.expect, current.hash)
    const buffer = current.buffer as Buffer
    if (buffer.subarray(0, 8192).includes(0)) throw new RemoteError('binary', say().binaryNotPatchable)
    const content = Buffer.from(applyEdits(buffer.toString('utf8'), args.edits), 'utf8')
    if (content.length > WRITE_BYTE_LIMIT) throw new RemoteError('too-large', say().writeTooLarge)
    const result = { path: target.path, sha256: fileHash(content) }
    this.#replace(key, args.opId, target, current, content, result)
    return result
  }

  #expect(expected: unknown, current: string) {
    if (typeof expected !== 'string' || !expected) throw new RemoteError('no-hash', say().hashRequired)
    if (expected !== current) throw new RemoteError('changed', say().fileChanged(this.#deps.name(), current))
  }

  #files(key: RemoteTurnKey): TurnFileWrites[] {
    const rows = this.#deps.db
      .prepare(
        'SELECT path, before_hash, after_hash FROM remote_turn_writes WHERE peer_id = ? AND project_id = ? AND session = ? AND turn = ? ORDER BY id',
      )
      .all(key.peerId, key.projectId, key.session, key.turn) as unknown as WriteRow[]
    const files = new Map<string, TurnFileWrites>()
    for (const row of rows) {
      const file = files.get(row.path)
      if (row.after_hash === KEEP_FILE) {
        if (file) file.uncertain = true
        continue
      }
      if (file) {
        file.writes.push(row)
        file.last = row.after_hash
      } else
        files.set(row.path, { path: row.path, created: row.before_hash === null, last: row.after_hash, writes: [row] })
    }
    return [...files.values()]
  }

  assertOpen(key: RemoteTurnKey) {
    if (this.#undone(key)) throw new RemoteError('turn-undone', say().turnUndoneNoWrite)
  }

  #undone(key: RemoteTurnKey) {
    return Boolean(
      this.#deps.db
        .prepare('SELECT 1 FROM remote_turn_undone WHERE peer_id = ? AND project_id = ? AND session = ? AND turn = ?')
        .get(key.peerId, key.projectId, key.session, key.turn),
    )
  }

  #counts(file: TurnFileWrites): TurnFile {
    let additions = 0
    let deletions = 0
    for (const write of file.writes) {
      const diff = lineDiff(
        this.#blob(write.before_hash) ?? Buffer.alloc(0),
        this.#blob(write.after_hash) ?? Buffer.alloc(0),
      )
      additions += diff.additions
      deletions += diff.deletions
    }
    return { path: file.path, previousPath: null, status: file.created ? 'added' : 'modified', additions, deletions }
  }

  async #pluginReports(key: RemoteTurnKey, action: 'describe' | 'check', plugins: readonly string[] = []) {
    if (!this.#deps.pluginTurns) return [] as PluginTurnReport[]
    const thread = pluginThreadKey(key.peerId, key.session)
    return action === 'describe'
      ? this.#deps.pluginTurns.describe(key.projectId, thread, key.turn).catch(() => [])
      : this.#deps.pluginTurns.check(key.projectId, thread, key.turn, plugins)
  }

  async changes(key: RemoteTurnKey): Promise<RemoteTurnChanges> {
    const reports = await this.#pluginReports(key, 'describe')
    return {
      files: this.#files(key).map((row) => this.#counts(row)),
      plugins: reports.flatMap((answer) =>
        answer.report?.changed
          ? [{ plugin: answer.plugin, name: answer.name, summary: answer.report.summary, items: answer.report.items }]
          : [],
      ),
      undone: this.#undone(key),
    }
  }

  patchOf(key: RemoteTurnKey, path: unknown) {
    const file = this.#files(key).find((candidate) => candidate.path === path)
    if (!file) throw new RemoteError('not-found', say().notFound)
    const hunks = file.writes.flatMap((write) =>
      hunksOf(this.#blob(write.before_hash) ?? Buffer.alloc(0), this.#blob(write.after_hash) ?? Buffer.alloc(0)),
    )
    return { path: file.path, patch: [`--- a/${file.path}`, `+++ b/${file.path}`, ...hunks].join('\n') }
  }

  #latest(key: RemoteTurnKey) {
    const row = this.#deps.db
      .prepare(
        'SELECT turn FROM remote_turn_writes w WHERE peer_id = ? AND project_id = ? AND session = ? AND after_hash <> ? AND NOT EXISTS (SELECT 1 FROM remote_turn_undone u WHERE u.peer_id = w.peer_id AND u.project_id = w.project_id AND u.session = w.session AND u.turn = w.turn) ORDER BY id DESC LIMIT 1',
      )
      .get(key.peerId, key.projectId, key.session, KEEP_FILE) as { turn: string } | undefined
    return row?.turn ?? null
  }

  async undo(root: string, key: RemoteTurnKey, confirmed: boolean, recheck?: () => void): Promise<RemoteUndoResult> {
    if (this.#undone(key)) return { ok: false, error: say().alreadyUndone }
    const files = this.#files(key)
    const described = await this.#pluginReports(key, 'describe')
    const touched = described.filter((answer) => answer.report?.changed).map((answer) => answer.plugin)
    if (!files.length && !touched.length) return { ok: false, error: say().nothingToUndo }
    const latest = this.#latest(key)
    if (files.length && latest !== key.turn) return { ok: false, error: say().notLatestTurn }
    const checked = touched.length ? await this.#pluginReports(key, 'check', touched) : []
    const reports = checked.filter((answer) => !answer.report || answer.report.changed)
    const unreachable = reports.find((answer) => !answer.report)
    if (unreachable) return { ok: false, error: unreachable.error ?? say().pluginFailed(unreachable.plugin) }
    const blocked = reports.find((answer) => answer.report?.blocked)
    if (blocked) return { ok: false, error: blocked.report?.blocked ?? '' }
    const confirm = reports
      .filter((answer) => answer.report?.conflicts.length)
      .map((answer) => ({ plugin: answer.plugin, name: answer.name, items: answer.report?.conflicts ?? [] }))
    if (confirm.length && !confirmed) return { ok: false, error: say().confirmPluginUndo, confirm }
    let plugins: PluginTurnUndone[] = []
    if (reports.length && this.#deps.pluginTurns) {
      recheck?.()
      const applied = await this.#deps.pluginTurns.apply(
        key.projectId,
        pluginThreadKey(key.peerId, key.session),
        key.turn,
        reports.map((answer) => answer.plugin),
        recheck,
      )
      const failed = applied.find((answer) => !answer.report?.ok)
      if (failed)
        return {
          ok: false,
          error: say().pluginNotUndone(failed.plugin, failed.report?.error ?? failed.error ?? ''),
        }
      plugins = applied.map((answer) => ({
        plugin: answer.plugin,
        name: answer.name,
        summary: answer.report?.summary ?? null,
      }))
    }
    recheck?.()
    const paths: string[] = []
    const kept: string[] = []
    for (const file of files) {
      if (!file.uncertain && this.#revert(root, file)) paths.push(file.path)
      else kept.push(file.path)
    }
    this.#deps.db
      .prepare(
        'INSERT OR IGNORE INTO remote_turn_undone (peer_id, project_id, session, turn, at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(key.peerId, key.projectId, key.session, key.turn, this.#now)
    return { ok: true, paths, kept, plugins }
  }

  #revert(root: string, file: TurnFileWrites) {
    let target: ReturnType<typeof resolveWritable>
    try {
      target = resolveWritable(root, file.path, this.#deps.name())
    } catch {
      return false
    }
    const current = readCurrent(target.full, target.exists)
    if (current.hash !== file.last || !current.buffer) return false
    let result: Buffer = current.buffer
    for (const write of [...file.writes].reverse()) {
      const after = this.#blob(write.after_hash)
      const before = write.before_hash === null ? Buffer.alloc(0) : this.#blob(write.before_hash)
      if (!after || !before) return false
      const merged = mergeBack(result, after, before)
      if (!merged) return false
      result = merged
    }
    if (file.created && result.length === 0) rmSync(target.full, { force: true })
    else writeAtomic(target.full, result)
    return true
  }

  forgetPeer(peerId: string) {
    for (const table of ['remote_ops', 'remote_turn_writes', 'remote_turn_undone'])
      this.#deps.db.prepare(`DELETE FROM ${table} WHERE peer_id = ?`).run(peerId)
  }
}

function withFiles<T>(contents: Buffer[], run: (paths: string[]) => T) {
  const dir = join(process.env.TMPDIR || '/tmp', `dfs-remote-diff-${randomBytes(6).toString('hex')}`)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  try {
    const paths = contents.map((content, index) => {
      const path = join(dir, String(index))
      writeFileSync(path, content)
      return path
    })
    return run(paths)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function hunksOf(before: Buffer, after: Buffer) {
  return withFiles([before, after], ([a, b]) => {
    const run = spawnSync('git', ['diff', '--no-index', '--no-color', '--no-ext-diff', '-U3', '--', a, b], {
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
    })
    const lines = (run.stdout ?? '').replace(/\n$/, '').split('\n')
    const start = lines.findIndex((line) => line.startsWith('@@'))
    return start < 0 ? [] : lines.slice(start)
  })
}

function lineDiff(before: Buffer, after: Buffer) {
  let additions = 0
  let deletions = 0
  for (const line of hunksOf(before, after)) {
    if (line.startsWith('+')) additions++
    else if (line.startsWith('-')) deletions++
  }
  return { additions, deletions }
}

function mergeBack(current: Buffer, after: Buffer, before: Buffer) {
  if (current.equals(after)) return before
  return withFiles([current, after, before], ([ours, base, theirs]) => {
    const run = spawnSync('git', ['merge-file', '-p', '--quiet', ours, base, theirs], { maxBuffer: 16 * 1024 * 1024 })
    return run.status === 0 ? Buffer.from(run.stdout ?? '') : null
  })
}
