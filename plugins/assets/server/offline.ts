import { copyOf, parseRemoteRef, remoteRef } from '@dfs/contracts'
import { transaction } from '@dfs/plugin-server/database'
import { z } from 'zod'
import { offlineCopy } from '../shared/copy/offline.ts'
import { type OfflineProgress, type OfflineReply, offlineTotals } from '../shared/offline.ts'
import { fileKeyFor } from './hash.ts'
import { LIST_LIMIT } from './library.ts'
import { offlineCache } from './offline-cache.ts'
import { type Entry, type OfflineDeps, offlineIndex, partKey } from './offline-index.ts'
import { extensionOf } from './probe.ts'
import { Disconnected } from './remote-assets.ts'
import { checkDestination } from './storage.ts'
import { describeWriteError } from './uploads.ts'

const command = z.object({
  action: z.enum([
    'list',
    'start',
    'add',
    'pause',
    'resume',
    'cancel',
    'link',
    'unlink',
    'release',
    'inspect',
    'clean',
    'status',
  ]),
  project: z.string().max(200),
  keys: z.array(z.string().length(64)).max(LIST_LIMIT).default([]),
  version: z.string().optional(),
  range: z.enum(['used', 'all', 'custom']).optional(),
})

interface Job {
  project: string
  files: Entry[]
  progress: OfflineProgress
}
const say = () => copyOf(offlineCopy)
const unfinished = (p: OfflineProgress) => p.status !== 'done' && p.status !== 'cancelled'

export class OfflineAssets {
  readonly #deps: OfflineDeps
  readonly #active = new Map<string, { job: Job; stop: AbortController; done: Promise<void> }>()
  readonly #retries = new Map<string, NodeJS.Timeout>()
  readonly #changing = new Set<string>()
  constructor(deps: OfflineDeps) {
    this.#deps = deps
  }

  running(project: string) {
    return this.#active.has(project) || this.#retries.has(project)
  }
  get busy() {
    return this.#active.size > 0
  }

  #save(job: Job) {
    this.#deps.originals.db
      .prepare('INSERT OR REPLACE INTO offline_jobs(project_id,job) VALUES(?,?)')
      .run(job.project, JSON.stringify(job))
  }

  #load(project: string) {
    const active = this.#active.get(project)
    if (active) return active.job
    const row = this.#deps.originals.db.prepare('SELECT job FROM offline_jobs WHERE project_id=?').get(project)
    if (!row) return null
    const job = JSON.parse(String(row.job)) as Job
    const p = job.progress
    if (p.status === 'running' || (p.status === 'waiting' && !this.#retries.has(project))) p.status = 'paused'
    return job
  }

  async execute(input: unknown): Promise<OfflineReply> {
    const data = command.safeParse(input)
    if (!data.success) return { ok: false, error: say().invalid }
    const { project, action, keys, version, range } = data.data
    const changing = action !== 'list' && action !== 'status' && action !== 'inspect'
    if (changing && this.#changing.has(project)) return { ok: false, error: say().busy, retryable: true }
    if (changing) this.#changing.add(project)
    try {
      if (action === 'status') return { ok: true, job: this.#load(project)?.progress ?? null }
      if (action === 'inspect' || action === 'clean') {
        if (action === 'clean' && (!version || this.busy)) throw new Error(say().stale)
        const cache = await offlineCache(this.#deps, action === 'clean' ? version : undefined)
        return { ok: true, cache }
      }
      if (action === 'pause' || action === 'cancel') {
        const job = this.#load(project)
        if (!job || !unfinished(job.progress)) throw new Error(say().stale)
        clearTimeout(this.#retries.get(project))
        this.#retries.delete(project)
        const running = this.#active.get(project)
        running?.stop.abort()
        await running?.done
        if (!unfinished(job.progress)) return { ok: true, job: job.progress }
        job.progress.status = action === 'pause' ? 'paused' : 'cancelled'
        job.progress.error = null
        if (action === 'cancel') {
          job.progress.bytes = job.files.slice(0, job.progress.done).reduce((n, file) => n + file.size, 0)
          for (const f of job.files) await this.#deps.uploads.cancelOffline(partKey(project, f))
        }
        this.#save(job)
        return { ok: true, job: job.progress }
      }
      const { entries, view } = await offlineIndex(this.#deps, project)
      const job = this.#load(view.project ?? '')
      const { originals } = this.#deps
      const { library, db } = originals
      if (action === 'list') {
        if (job) {
          view.job = job.progress
          if (!this.#active.has(job.project) && unfinished(job.progress)) {
            job.progress.bytes = 0
            job.progress.done = 0
            for (const f of job.files) {
              const record = library.byHash(f.hash)
              if (
                record &&
                db
                  .prepare('SELECT 1 FROM offline_pins WHERE asset_id=? AND project_id=?')
                  .get(record.id, job.project) &&
                (await originals.available(record))
              ) {
                job.progress.done++
                job.progress.bytes += record.size
              } else job.progress.bytes += entries.get(f.key)?.offset ?? 0
            }
          }
          if (job.progress.status === 'done') {
            const previous = JSON.stringify(job)
            for (const file of job.files) {
              const record = library.byHash(file.hash)
              if (!record || !(await originals.available(record))) {
                job.progress.status = 'failed'
                job.progress.current = file.name
                job.progress.error = say().changed
                job.progress.bytes -= file.size
                job.progress.done--
                db.prepare('UPDATE offline_jobs SET job=? WHERE project_id=? AND job=?').run(
                  JSON.stringify(job),
                  job.project,
                  previous,
                )
                break
              }
            }
          }
        }
        return { ok: true, view }
      }
      if (!project) throw new Error(say().invalid)
      if (this.#active.has(project)) throw new Error(say().busy)
      if (action === 'release') {
        if (job && unfinished(job.progress)) throw new Error(say().busy)
        transaction(db, () => {
          db.prepare('DELETE FROM offline_pins WHERE project_id=?').run(project)
          db.prepare('DELETE FROM offline_jobs WHERE project_id=?').run(project)
        })
        library.sourceChanged()
        return { ok: true }
      }
      if (action === 'start' && range !== 'custom') {
        if (range === 'used' ? view.usedIncomplete : view.incomplete) throw new Error(say().incomplete)
        if (range) {
          const expected = view.files.filter((file) => (range === 'used' ? file.used : file.available))
          const received = new Set(keys)
          if (expected.length !== received.size || expected.some((file) => !received.has(file.key)))
            throw new Error(say().stale)
        }
      }
      const selection = action === 'resume' && job && unfinished(job.progress) ? job.files.map((f) => f.key) : keys
      const files = selection.map((key, index) => {
        const file = entries.get(key)
        if (!file) throw new Error(say().stale)
        const previous = action === 'resume' ? job?.files[index] : undefined
        if (previous?.transferKey && previous.transferKey !== file.transferKey && !file.localId)
          throw new Error(say().stale)
        return file
      })
      if (!files.length) throw new Error(say().invalid)
      if (action === 'link' || action === 'unlink') {
        if (parseRemoteRef(project)) throw new Error(say().invalid)
        transaction(db, () => {
          for (const file of files) {
            const o = file.origin
            if (!o) throw new Error(say().invalid)
            const ref = remoteRef(o.machine, o.id)
            if (action === 'link')
              db.prepare('INSERT OR REPLACE INTO offline_links(project_id,ref,hash,grant_key) VALUES(?,?,?,?)').run(
                project,
                ref,
                o.hash,
                o.key,
              )
            else
              db.prepare('DELETE FROM offline_links WHERE project_id=? AND ref=? AND grant_key=? AND hash=?').run(
                project,
                ref,
                o.key,
                o.hash,
              )
          }
        })
        library.sourceChanged()
        return { ok: true }
      }
      if (action === 'resume' && (!job || !unfinished(job.progress))) throw new Error(say().stale)
      if (action !== 'resume' && job && unfinished(job.progress)) throw new Error(say().busy)
      const adding = action === 'resume' ? !!job?.progress.adding : action === 'add'
      if (adding && (files.length !== 1 || parseRemoteRef(project))) throw new Error(say().invalid)
      if (action === 'resume' && adding && !job?.files[0]?.localId && files[0]) files[0].localId = undefined
      const { unique, total, missing, space } = offlineTotals(files)
      if (missing.length)
        return {
          ok: false,
          error: say().missing,
          retryable: missing.every((file) => entries.get(file.key)?.disconnected),
        }
      if (view.free === null || space > view.free) throw new Error(say().space)
      clearTimeout(this.#retries.get(project))
      this.#retries.delete(project)
      const progress: OfflineProgress = {
        status: 'running',
        count: unique.length,
        done: 0,
        bytes: unique.reduce((n, file) => n + file.offset, 0),
        total,
        current: '',
        error: null,
        adding,
      }
      const next = { project, files: unique, progress }
      this.#save(next)
      this.#launch(next)
      return { ok: true, job: progress }
    } catch (error) {
      return { ok: false, error: describeWriteError(error) }
    } finally {
      if (changing) this.#changing.delete(project)
    }
  }

  #launch(job: Job) {
    const stop = new AbortController()
    const done = this.#run(job, stop.signal).finally(() => this.#active.delete(job.project))
    this.#active.set(job.project, { job, stop, done })
  }

  async #run(job: Job, signal: AbortSignal) {
    const { project, progress: p } = job
    const { originals, add } = this.#deps
    const { db, library } = originals
    let writing = false
    try {
      for (const file of job.files) {
        signal.throwIfAborted()
        const before = p.bytes - file.offset
        p.current = file.name
        const record = await this.#prepare(job, file, signal, (n) => {
          p.bytes = before + n
        })
        signal.throwIfAborted()
        if (!parseRemoteRef(project)) {
          if (!(await this.#deps.projects.destinations()).some((item) => item.id === project))
            throw new Error(say().stale)
          signal.throwIfAborted()
        }
        if (p.adding) {
          if (file.origin && !file.localId) await this.#deps.remote.original(file.origin, null, signal)
          signal.throwIfAborted()
          writing = true
          library.retain(record.id)
          await add(project, record.id)
        } else {
          db.prepare('INSERT OR IGNORE INTO offline_pins(project_id,asset_id) VALUES(?,?)').run(project, record.id)
          if (file.machine && file.origin && !parseRemoteRef(project)) {
            const o = file.origin
            db.prepare('INSERT OR IGNORE INTO offline_links(project_id,ref,hash,grant_key) VALUES(?,?,?,?)').run(
              project,
              remoteRef(o.machine, o.id),
              o.hash,
              o.key,
            )
          }
        }
        p.done++
        p.bytes = before + file.size
      }
      p.status = 'done'
      p.current = ''
    } catch (error) {
      if (signal.aborted) p.status = 'paused'
      else if (!writing && error instanceof Disconnected) {
        p.status = 'waiting'
        const timer = setTimeout(() => void this.#retry(job), 4000)
        this.#retries.set(project, timer)
      } else {
        p.error = describeWriteError(error)
        p.status = 'failed'
      }
    } finally {
      this.#save(job)
    }
  }

  async #retry(job: Job) {
    const { project } = job
    const timer = this.#retries.get(project)
    const result = await this.execute({ project, action: 'resume' })
    if (result.ok || this.#retries.get(project) !== timer) return
    if (result.retryable) {
      this.#retries.set(
        project,
        setTimeout(() => void this.#retry(job), 5000),
      )
      return
    }
    this.#retries.delete(project)
    job.progress.status = 'failed'
    job.progress.error = result.error
    this.#save(job)
  }

  async #prepare(job: Job, file: Entry, signal: AbortSignal, progress: (n: number) => void) {
    const { originals, uploads, remote } = this.#deps
    const { library } = originals
    const local = library.byHash(file.hash)
    if (local && local.size !== file.size) throw new Error(say().changed)
    if (local && (await originals.available(local))) {
      if (file.origin) await uploads.cancelOffline(partKey(job.project, file))
      if (local.preservation === 'external') {
        let copied = 0
        return originals.preserve(local, signal, (n) => {
          copied += n
          progress(copied)
        })
      }
      return local
    }
    const origin = file.origin
    if (!origin) throw new Error(say().missing)
    if (local && (await originals.stored(local)) === 'conflict') throw new Error(say().changed)
    if (!/^[a-f0-9]{64}$/.test(file.hash)) throw new Error(say().changed)
    const target = local?.fileKey ?? fileKeyFor(file.hash, extensionOf(`file${origin.ext}`))
    await originals.gate.write(() => checkDestination(originals.gate.path(target)))
    const key = partKey(job.project, file)
    let part = await uploads.beginOffline(key, file.name, file.size, origin, file.offset)
    try {
      for (;;) {
        signal.throwIfAborted()
        const data = part.offset === file.size ? Buffer.alloc(0) : await remote.original(origin, part.offset, signal)
        signal.throwIfAborted()
        if (part.offset + data.length > file.size) throw new Error(say().changed)
        const result = await uploads.appendOffline(part.id, part.offset, data, this.#deps.free)
        if (!result.ok) {
          const available = await uploads.offlinePart(key, origin, file.size).catch(() => null)
          progress(available?.offset ?? 0)
          throw new Error(result.error)
        }
        part = result.session
        progress(part.offset)
        if (result.session.state !== 'done') continue
        const record = result.record
        if (!record || record.hash !== file.hash || record.size !== file.size || !(await originals.available(record)))
          throw new Error(say().changed)
        await uploads.cancel(part.id, null)
        return record
      }
    } finally {
      const left = await uploads.session(part.id)
      if (left?.state === 'uploading') await uploads.itemAction(part.id, 'pause')
    }
  }
}
