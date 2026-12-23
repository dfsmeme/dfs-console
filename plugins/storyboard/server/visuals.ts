import { createHash, randomBytes } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, readFile, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import type {
  AssetContent,
  HostVideoPlatform,
  StoreMadeRequest,
  StoreRenderResponse,
  VideoPlatform,
} from '@dfs/contracts'
import {
  VISUAL_ACTIVE,
  type VisualFile,
  type VisualJob,
  type VisualKind,
  type VisualRole,
  type VisualState,
  type VisualView,
  visualActive,
  visualEnded,
} from '../shared/visuals.ts'
import { problemText, type VisualProblem, type VisualProblemCode, type visualsCopy } from './copy/visuals.ts'
import type { Database } from './db.ts'
import type { Service } from './service.ts'
import {
  aspectOf,
  mediaTypeOf,
  type PlatformAccess,
  PlatformError,
  type PlatformJob,
  type PlatformSeen,
  VISUAL_ADAPTERS,
  type VisualAdapter,
  type VisualBytes,
} from './visual-platforms.ts'

const SHOWN = 50
const WAIT_LIMIT_MS = 24 * 60 * 60 * 1000
const DOWNLOAD_TRIES = 20
const DISCARD_TRIES = 3
const RESULT_LIMIT = 1024 * 1024 * 1024
const DOWNLOAD_MS = 10 * 60_000
const DEFAULT_SECONDS = 5
const STOP_MS = 5000
const PURPOSE_LIMIT = 500

interface StoredVisual extends VisualJob {
  problem: VisualProblem | null
  testUrl: string | null
  threadId: string | null
  decidedBy: string | null
  dismissed: boolean
  sent: boolean
  uploads: string[]
  remote: PlatformJob | null
  resultUrl: string | null
  submittedAt: number | null
  tries: number
}

export class VisualFault extends Error {
  readonly problem: VisualProblem

  constructor(code: VisualProblemCode, detail = '') {
    super(code)
    this.problem = { code, detail }
  }
}

export interface VisualAsk {
  material: string
  kind: VisualKind
  files: { role: VisualRole; assetId: string }[]
  prompt: string
  purpose: string
  seconds: number | null
}

export interface VisualsOptions {
  db: Database
  projectId: string | null
  service: Service
  workDir: string
  platform: (asked: VideoPlatform | null) => Promise<HostVideoPlatform>
  content: (assetId: string) => Promise<AssetContent | null>
  store: (request: StoreMadeRequest) => Promise<StoreRenderResponse>
  fetch?: typeof fetch
  now?: () => number
  pause?: (ms: number) => number
}

function sha256(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex')
}

function pollDelay(age: number) {
  if (age < 60_000) return 5000
  return age < 10 * 60_000 ? 10_000 : 20_000
}

function resultName(job: VisualJob) {
  const base = [...(job.what || job.purpose)]
    .map((char) => (/[\p{Cc}/\\:*?"<>|]/u.test(char) ? ' ' : char))
    .slice(0, 60)
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
  return `${base || job.id}.mp4`
}

export function visualView(job: StoredVisual, copy: typeof visualsCopy.zh | typeof visualsCopy.en): VisualView {
  const {
    testUrl,
    uploads,
    problem,
    threadId: _thread,
    decidedBy: _by,
    dismissed: _dismissed,
    sent: _sent,
    remote: _remote,
    resultUrl: _result,
    submittedAt: _submitted,
    tries: _tries,
    ...shown
  } = job
  return {
    ...shown,
    problem: problem ? problemText(copy, problem) : null,
    canCancel: Boolean(VISUAL_ADAPTERS[job.platform].cancel),
    test: testUrl !== null,
    leftover: visualEnded(job.state) && uploads.length > 0,
  }
}

export class Visuals {
  readonly #options: VisualsOptions
  readonly #running = new Map<string, Promise<void>>()
  readonly #wakers = new Map<string, () => void>()
  readonly #nudged = new Set<string>()
  #storing: string | null = null
  #stopping = false

  constructor(options: VisualsOptions) {
    this.#options = options
  }

  get busy() {
    return this.#storing !== null || this.#rows(['submitting']).length > 0
  }

  start() {
    for (const job of this.#rows(VISUAL_ACTIVE)) this.#run(job.id)
    for (const job of this.#recent()) if (visualEnded(job.state) && job.uploads.length) this.#run(job.id)
  }

  async stop() {
    this.#stopping = true
    for (const wake of this.#wakers.values()) wake()
    await Promise.race([this.idle(), sleep(STOP_MS, undefined, { ref: false })])
  }

  async idle() {
    await Promise.all(this.#running.values())
  }

  shown() {
    return this.#recent().filter((job) => !job.dismissed)
  }

  recent() {
    return this.#recent()
  }

  get(id: string): StoredVisual {
    const job = this.#row(id)
    if (!job) throw new VisualFault('unknown', id)
    return job
  }

  async request(ask: VisualAsk, threadId: string | null): Promise<StoredVisual> {
    const { projectId, service } = this.#options
    if (projectId === null) throw new VisualFault('noProject')
    this.#target(ask.material)
    const host = await this.#platform(null)
    if (!host.platform) throw new VisualFault('noPlatform')
    if (!host.key) throw new VisualFault('noKey', host.platform)
    const adapter = VISUAL_ADAPTERS[host.platform]
    if (ask.kind === 'broll' && !ask.prompt) throw new VisualFault('needPrompt')
    const limit = adapter.prompt[ask.kind]
    if ([...ask.prompt].length > limit) throw new VisualFault('longPrompt', String(limit))
    const { min, max } = adapter.seconds
    const seconds = ask.kind === 'aroll' ? null : (ask.seconds ?? Math.max(min, DEFAULT_SECONDS))
    if (seconds !== null && (!Number.isInteger(seconds) || seconds < min || seconds > max))
      throw new VisualFault('badSeconds', `${min}–${max}`)
    const files: VisualFile[] = []
    for (const { role, assetId } of ask.files) files.push(await this.#check(adapter, role, assetId))

    const { panel, material } = this.#target(ask.material)
    const { width, height } = service.board
    const withImage = files.some((file) => file.role === 'image')
    const job: StoredVisual = {
      id: `vis_${randomBytes(8).toString('hex')}`,
      state: 'pending',
      kind: ask.kind,
      panelId: panel.id,
      materialId: material.id,
      what: material.what,
      purpose: ask.purpose.slice(0, PURPOSE_LIMIT),
      prompt: ask.prompt,
      seconds,
      aspect: ask.kind === 'broll' && !withImage ? aspectOf(width, height) : null,
      platform: host.platform,
      model: adapter.model(ask.kind, withImage),
      files,
      progress: null,
      ahead: null,
      cancel: null,
      assetId: null,
      linked: false,
      at: this.#now(),
      problem: null,
      testUrl: host.testUrl,
      threadId,
      decidedBy: null,
      dismissed: false,
      sent: false,
      uploads: [],
      remote: null,
      resultUrl: null,
      submittedAt: null,
      tries: 0,
    }
    for (const waiting of this.#rows(['pending'])) {
      if (waiting.materialId !== job.materialId) continue
      if (sameAsk(waiting, job)) return waiting
      this.#patch(waiting.id, { state: 'replaced', problem: { code: 'newer', detail: '' }, dismissed: true })
    }
    for (const old of this.#rows(['replaced']))
      if (old.materialId === job.materialId) this.#patch(old.id, { dismissed: true })
    this.#options.db
      .prepare('INSERT INTO visual_jobs (project_id, id, state, doc, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(projectId, job.id, job.state, JSON.stringify(job), job.at)
    service.changed()
    return job
  }

  async approve(id: string, device: string): Promise<StoredVisual> {
    const job = this.#pending(id)
    const host = await this.#platform(null)
    const adapter = VISUAL_ADAPTERS[job.platform]
    const withImage = job.files.some((file) => file.role === 'image')
    const samePlatform =
      host.platform === job.platform && host.testUrl === job.testUrl && adapter.model(job.kind, withImage) === job.model
    if (!samePlatform) return this.#void(id, 'platformChanged')
    if (!host.key) throw new VisualFault('noKey', job.platform)
    const parts: VisualBytes[] = []
    for (const file of job.files) {
      const part = await this.#read(file)
      if (!part) return this.#void(id, 'fileChanged', file.name)
      parts.push(part)
    }
    this.#pending(id)
    const target = this.#find(job.materialId)
    if (!target) return this.#void(id, 'materialGone')
    if (target.material.ref) return this.#void(id, 'materialFilled')
    const taken = this.#patch(id, { state: 'submitting', decidedBy: device })
    this.#run(id, { parts, access: this.#access(host.key, host.testUrl) })
    return taken
  }

  reject(id: string, device: string): StoredVisual {
    this.#pending(id)
    return this.#patch(id, { state: 'rejected', decidedBy: device, dismissed: true })
  }

  cancel(id: string): StoredVisual {
    const job = this.get(id)
    if (job.state === 'pending')
      return this.#patch(id, { state: 'cancelled', problem: { code: 'nothingSent', detail: '' } })
    if (!visualActive(job.state)) throw new VisualFault('ended')
    if (this.#storing === id) throw new VisualFault('storing')
    if (job.cancel) return job
    const asked = this.#patch(id, { cancel: 'asked' })
    this.#nudged.add(id)
    this.#wakers.get(id)?.()
    return asked
  }

  dismiss(id: string): StoredVisual {
    const job = this.get(id)
    if (!visualEnded(job.state)) throw new VisualFault('decided')
    return this.#patch(id, { dismissed: true })
  }

  #now() {
    return (this.#options.now ?? Date.now)()
  }

  #access(key: string, testUrl: string | null): PlatformAccess {
    return { key, testUrl, fetch: this.#options.fetch ?? fetch }
  }

  async #platform(asked: VideoPlatform | null) {
    try {
      return await this.#options.platform(asked)
    } catch (error) {
      throw new VisualFault('hostDown', (error as Error).message)
    }
  }

  #rows(states: readonly VisualState[]): StoredVisual[] {
    const marks = states.map(() => '?').join(', ')
    return this.#options.db
      .prepare(`SELECT doc FROM visual_jobs WHERE project_id = ? AND state IN (${marks}) ORDER BY created_at, id`)
      .all(this.#options.projectId, ...states)
      .map((row) => JSON.parse((row as { doc: string }).doc) as StoredVisual)
  }

  #recent(): StoredVisual[] {
    return this.#options.db
      .prepare('SELECT doc FROM visual_jobs WHERE project_id = ? ORDER BY created_at DESC, id DESC LIMIT ?')
      .all(this.#options.projectId, SHOWN)
      .map((row) => JSON.parse((row as { doc: string }).doc) as StoredVisual)
  }

  #row(id: string): StoredVisual | null {
    const row = this.#options.db
      .prepare('SELECT doc FROM visual_jobs WHERE project_id = ? AND id = ?')
      .get(this.#options.projectId, id) as { doc: string } | undefined
    return row ? (JSON.parse(row.doc) as StoredVisual) : null
  }

  #patch(id: string, change: Partial<StoredVisual>): StoredVisual {
    const before = this.get(id)
    const next = { ...before, ...change }
    const doc = JSON.stringify(next)
    if (doc === JSON.stringify(before)) return before
    this.#options.db
      .prepare('UPDATE visual_jobs SET state = ?, doc = ? WHERE project_id = ? AND id = ?')
      .run(next.state, doc, this.#options.projectId, id)
    this.#options.service.changed()
    return next
  }

  #pending(id: string) {
    const job = this.get(id)
    if (job.state !== 'pending') throw new VisualFault('decided')
    return job
  }

  #void(id: string, code: VisualProblemCode, detail = '') {
    this.#pending(id)
    return this.#patch(id, { state: 'replaced', problem: { code, detail } })
  }

  #end(id: string, state: VisualState, code: VisualProblemCode | null = null, detail = '') {
    this.#patch(id, { state, progress: null, ahead: null, problem: code ? { code, detail } : null })
  }

  #find(materialId: string) {
    for (const panel of this.#options.service.board.panels) {
      const material = panel.materials.find((candidate) => candidate.id === materialId)
      if (material) return { panel, material }
    }
    return null
  }

  #target(materialId: string) {
    const found = this.#find(materialId)
    if (!found) throw new VisualFault('noMaterial', materialId)
    if (found.material.ref) throw new VisualFault('filled')
    const active = this.#rows(VISUAL_ACTIVE).find((job) => job.materialId === materialId)
    if (active) throw new VisualFault('running', active.id)
    return found
  }

  async #check(adapter: VisualAdapter, role: VisualRole, assetId: string): Promise<VisualFile> {
    const content = await this.#options.content(assetId)
    if (!content?.asset || !content.localPath) throw new VisualFault('fileMissing', assetId)
    const { name, duration, width, height } = content.asset
    const size = (await stat(content.localPath).catch(() => null))?.size
    if (size === undefined) throw new VisualFault('fileMissing', name)
    if (size > adapter.bytes[role]) throw new VisualFault('tooBig', name)
    const bytes = await readFile(content.localPath).catch(() => null)
    if (!bytes) throw new VisualFault('fileMissing', name)
    const type = mediaTypeOf(bytes)
    if (role === 'audio' ? !type?.startsWith('audio/') : !type?.startsWith('image/'))
      throw new VisualFault(role === 'audio' ? 'badAudio' : 'badImage', name)
    if (role === 'image' && adapter.minImageSide && width && height) {
      const ratio = width / height
      if (Math.min(width, height) < adapter.minImageSide || ratio < 0.4 || ratio > 2.5)
        throw new VisualFault('smallImage', name)
    }
    return { role, assetId, hash: sha256(bytes), name, seconds: duration }
  }

  async #read({ role, assetId, hash, name }: VisualFile): Promise<VisualBytes | null> {
    const content = await this.#options.content(assetId)
    if (!content?.localPath) return null
    const bytes = await readFile(content.localPath).catch(() => null)
    const mimeType = bytes && mediaTypeOf(bytes)
    return bytes && mimeType && sha256(bytes) === hash ? { role, name, mimeType, bytes } : null
  }

  #run(id: string, start: Submission | null = null) {
    if (this.#running.has(id)) return
    const running = this.#drive(id, start)
      .catch((error: Error) => console.error(`Visual ${id}:`, error))
      .finally(() => this.#running.delete(id))
    this.#running.set(id, running)
  }

  async #drive(id: string, start: Submission | null) {
    while (!this.#stopping) {
      const job = this.#row(id)
      if (!job) return rm(this.#file(id), { force: true })
      if (!visualActive(job.state)) return this.#discard(job)
      const wait = await this.#step(job, start)
      if (wait) await this.#sleep(id, wait)
    }
  }

  #step(job: StoredVisual, start: Submission | null): Promise<number> {
    if (job.state === 'submitting') return this.#submit(job, start)
    if (job.cancel === 'asked') return this.#askCancel(job)
    return job.state === 'running' ? this.#look(job) : this.#save(job)
  }

  async #sleep(id: string, ms: number) {
    if (this.#stopping || this.#nudged.delete(id)) return
    const wake = new AbortController()
    this.#wakers.set(id, () => wake.abort())
    await sleep(this.#options.pause?.(ms) ?? ms, undefined, { signal: wake.signal, ref: false }).catch(() => {})
    this.#wakers.delete(id)
    this.#nudged.delete(id)
  }

  async #submit(job: StoredVisual, start: Submission | null): Promise<number> {
    const { id } = job
    const adapter = VISUAL_ADAPTERS[job.platform]
    if (!start) {
      this.#end(id, 'failed', job.sent ? 'unsure' : 'notSent')
      return 0
    }
    const cancelled = () => this.get(id).cancel !== null
    if (adapter.upload) {
      for (const part of start.parts) {
        if (cancelled()) break
        try {
          const upload = await adapter.upload(start.access, part)
          this.#patch(id, { uploads: [...this.get(id).uploads, upload] })
        } catch (error) {
          this.#end(id, 'failed', 'uploadFailed', platformError(error).message)
          return 0
        }
      }
    }
    if (cancelled()) {
      this.#end(id, 'cancelled', 'nothingSent')
      return 0
    }
    const { uploads } = this.#patch(id, { sent: true })
    try {
      const remote = await adapter.submit(start.access, {
        id,
        kind: job.kind,
        model: job.model,
        prompt: job.prompt,
        seconds: job.seconds,
        aspect: aspectOf(...sizeOf(job.aspect)),
        files: start.parts,
        uploads,
      })
      this.#patch(id, { state: 'running', remote, progress: 'queued', submittedAt: this.#now() })
      return pollDelay(0)
    } catch (error) {
      const { kind, message } = platformError(error)
      this.#end(id, 'failed', kind === 'unsure' ? 'unsure' : 'refused', message)
      return 0
    }
  }

  async #ask<T>(job: StoredVisual, call: (access: PlatformAccess, remote: PlatformJob) => Promise<T>): Promise<T> {
    let host: HostVideoPlatform
    try {
      host = await this.#options.platform(job.platform)
    } catch (error) {
      throw new PlatformError('unsure', (error as Error).message)
    }
    if (host.testUrl !== job.testUrl || !host.key || !job.remote) throw new PlatformError('key', job.platform)
    return call(this.#access(host.key, host.testUrl), job.remote)
  }

  async #askCancel(job: StoredVisual): Promise<number> {
    const { id } = job
    const { cancel } = VISUAL_ADAPTERS[job.platform]
    if (job.state === 'saving') {
      await rm(this.#file(id), { force: true })
      this.#end(id, 'dropped', 'finishedAnyway')
      return 0
    }
    if (!cancel) {
      this.#end(id, 'dropped', 'noCancel')
      return 0
    }
    try {
      const answer = await this.#ask(job, cancel)
      if (answer === 'cancelled') this.#end(id, 'cancelled')
      else if (answer === 'finished') this.#end(id, 'dropped', 'finishedAnyway')
      else this.#patch(id, { cancel: 'accepted', problem: null })
      return answer === 'asked' ? pollDelay(0) : 0
    } catch (error) {
      const { kind, message } = platformError(error)
      if (kind === 'gone') this.#end(id, 'failed', 'gone')
      else this.#patch(id, { problem: { code: 'cancelWaiting', detail: message } })
      return 10_000
    }
  }

  async #look(job: StoredVisual): Promise<number> {
    const { id } = job
    const age = this.#now() - (job.submittedAt ?? job.at)
    if (age > WAIT_LIMIT_MS) {
      this.#end(id, 'failed', 'tooLong')
      return 0
    }
    let seen: PlatformSeen
    try {
      seen = await this.#ask(job, VISUAL_ADAPTERS[job.platform].look)
    } catch (error) {
      const { kind, message } = platformError(error)
      if (kind === 'gone') this.#end(id, 'failed', 'gone')
      else this.#patch(id, { problem: { code: kind === 'key' ? 'keyRefused' : 'waiting', detail: message } })
      return 30_000
    }
    const cancel = this.get(id).cancel
    switch (seen.state) {
      case 'queued':
        this.#patch(id, { progress: 'queued', ahead: seen.ahead, problem: null })
        return pollDelay(age)
      case 'making':
        this.#patch(id, { progress: 'making', ahead: null, problem: null })
        return pollDelay(age)
      case 'cancelled':
        if (cancel) this.#end(id, 'cancelled')
        else this.#end(id, 'failed', 'platformCancelled')
        return 0
      case 'failed':
        this.#end(id, 'failed', 'platformFailed', seen.detail)
        return 0
      case 'done':
        if (cancel) this.#end(id, 'dropped', 'finishedAnyway')
        else this.#patch(id, { state: 'saving', resultUrl: seen.url, progress: null, ahead: null, problem: null })
        return 0
    }
  }

  #file(id: string) {
    return path.join(this.#options.workDir, `${id}.mp4`)
  }

  async #save(job: StoredVisual): Promise<number> {
    const { id } = job
    const file = this.#file(id)
    if (!(await stat(file).catch(() => null))) {
      try {
        const url = job.tries ? await this.#freshUrl(job) : job.resultUrl
        if (!url) throw new Error('no video url')
        await this.#download(url, job.testUrl, file)
      } catch (error) {
        const tries = job.tries + 1
        if (tries >= DOWNLOAD_TRIES) this.#end(id, 'failed', 'resultGone')
        else this.#patch(id, { tries, problem: { code: 'downloadFailed', detail: (error as Error).message } })
        return Math.min(60_000, 5000 * tries)
      }
    }
    if (this.get(id).cancel) return 0
    this.#storing = id
    try {
      const stored = await this.#store(job, file)
      if (!stored.ok) {
        this.#patch(id, { problem: { code: 'saveFailed', detail: stored.error } })
        return 30_000
      }
      const linked = await this.#link(job, stored.asset.id)
      this.#patch(id, { assetId: stored.asset.id, linked })
      this.#end(id, 'done', linked ? null : 'kept')
    } finally {
      this.#storing = null
    }
    await rm(file, { force: true })
    return 0
  }

  async #freshUrl(job: StoredVisual) {
    const seen = await this.#ask(job, VISUAL_ADAPTERS[job.platform].look)
    return seen.state === 'done' ? seen.url : null
  }

  async #download(from: string, testUrl: string | null, file: string) {
    const url = new URL(from)
    if (url.protocol !== 'https:' && url.origin !== testUrl) throw new Error('unexpected video url')
    const res = await (this.#options.fetch ?? fetch)(url, { signal: AbortSignal.timeout(DOWNLOAD_MS) })
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`)
    const part = `${file}.part`
    let size = 0
    const limited = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        size += chunk.length
        done(size > RESULT_LIMIT ? new Error('video too large') : null, chunk)
      },
    })
    await mkdir(path.dirname(file), { recursive: true })
    try {
      await pipeline(Readable.fromWeb(res.body as never), limited, createWriteStream(part))
      if (!size) throw new Error('empty video')
      await rename(part, file)
    } catch (error) {
      await rm(part, { force: true })
      throw error
    }
  }

  async #store(job: StoredVisual, file: string): Promise<StoreRenderResponse> {
    const { platform, model, kind, prompt, seconds, files } = job
    const inputs = files.map(({ role, assetId, hash }) => ({ role, assetId: assetId as never, hash }))
    try {
      return await this.#options.store({
        file,
        name: resultName(job),
        made: { platform, model, kind, prompt, seconds, inputs, madeAt: this.#now() },
      })
    } catch (error) {
      return { ok: false, reason: 'failed', error: (error as Error).message }
    }
  }

  async #link({ materialId }: StoredVisual, assetId: string) {
    const { service } = this.#options
    const op = () => {
      const found = this.#find(materialId)
      if (!found || found.material.ref) return null
      return [{ op: 'link_material', id: materialId, panel: found.panel.id, ref: { kind: 'asset', assetId } }]
    }
    const planned = op()
    if (!planned || !(await service.adopt(planned)).ok) return false
    const ops = op()
    return ops !== null && service.agentWrite(ops, null).ok
  }

  async #discard(job: StoredVisual) {
    const { discard } = VISUAL_ADAPTERS[job.platform]
    if (!discard) return
    for (let tries = 0; tries < DISCARD_TRIES && !this.#stopping; tries++) {
      const { uploads } = this.get(job.id)
      if (!uploads.length) return
      if (tries) await this.#sleep(job.id, 2000 * tries)
      const left: string[] = []
      for (const upload of uploads) {
        try {
          await this.#asPlatform(job, (access) => discard(access, upload))
        } catch {
          left.push(upload)
        }
      }
      this.#patch(job.id, { uploads: left })
    }
  }

  async #asPlatform<T>(job: StoredVisual, call: (access: PlatformAccess) => Promise<T>) {
    const host = await this.#options.platform(job.platform)
    if (host.testUrl !== job.testUrl || !host.key) throw new PlatformError('key', job.platform)
    return call(this.#access(host.key, host.testUrl))
  }
}

interface Submission {
  parts: VisualBytes[]
  access: PlatformAccess
}

function sizeOf(aspect: string | null): [number, number] {
  const [width = 16, height = 9] = (aspect ?? '16:9').split(':').map(Number)
  return [width, height]
}

function platformError(error: unknown) {
  return error instanceof PlatformError ? error : new PlatformError('unsure', (error as Error).message)
}

function sameAsk(left: StoredVisual, right: StoredVisual) {
  const content = ({
    kind,
    materialId,
    purpose,
    prompt,
    seconds,
    aspect,
    platform,
    model,
    files,
    testUrl,
  }: StoredVisual) =>
    JSON.stringify([kind, materialId, purpose, prompt, seconds, aspect, platform, model, files, testUrl])
  return content(left) === content(right)
}
