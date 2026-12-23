import { randomBytes } from 'node:crypto'
import { mkdir, readdir, rm } from 'node:fs/promises'
import path from 'node:path'
import type { Readable } from 'node:stream'
import { copyOf } from '@dfs/contracts'
import yazl from 'yazl'
import {
  draftRootOf,
  type JianyingReply,
  type JianyingRequest,
  type JianyingResult,
  type JianyingState,
} from '../../shared/jianying.ts'
import { jianyingCopy } from '../copy/jianying.ts'
import { EditProblem, type EditService, type EditSnapshot } from '../edit/service.ts'
import { type BuildOptions, buildDraft, JianyingProblem } from './build.ts'
import { safeName, sizeOf } from './files.ts'
import { freeName, localDraftRoot, moveDraft } from './folder.ts'

const say = () => copyOf(jianyingCopy)

export interface JianyingOptions {
  edit: Pick<EditService, 'read'>
  workDir: string
  title(): Promise<string>
  log(line: string): void
  localRoot?: () => Promise<string | null>
  build?: (options: BuildOptions) => Promise<string[]>
  now?: () => number
}

const two = (value: number) => String(value).padStart(2, '0')

function stamp(at: number) {
  const date = new Date(at)
  return `${two(date.getMonth() + 1)}${two(date.getDate())}-${two(date.getHours())}${two(date.getMinutes())}`
}

export class JianyingExports {
  readonly #options: JianyingOptions
  readonly #now: () => number
  #active: JianyingState['active'] = null
  #last: JianyingResult | null = null
  #abort: AbortController | null = null
  #running: Promise<void> = Promise.resolve()
  #closed = false

  constructor(options: JianyingOptions) {
    this.#options = options
    this.#now = options.now ?? Date.now
    this.#running = this.#clear()
  }

  get active() {
    return this.#active
  }

  #localRoot() {
    return (this.#options.localRoot ?? localDraftRoot)()
  }

  async state(): Promise<JianyingState> {
    return { folder: await this.#localRoot(), active: this.#active, last: this.#last }
  }

  async #clear() {
    await rm(this.#options.workDir, { recursive: true, force: true }).catch(() => {})
  }

  async start(request: JianyingRequest, threadId?: string | null): Promise<JianyingReply> {
    const refuse = (error: string) => ({ ok: false as const, error })
    const local = await this.#localRoot()
    const root = request.target === 'folder' ? local : draftRootOf(request.root)
    if (!root) return refuse(request.target === 'folder' ? say().noFolder : say().badRoot)
    if (this.#active) return refuse(say().busy(this.#active.name))
    if (this.#closed) return refuse(say().closed)
    const at = this.#now()
    const id = randomBytes(8).toString('hex')
    const abort = new AbortController()
    this.#abort = abort
    this.#active = { id, name: '', target: request.target, step: 'prepare', done: 0, total: 1, startedAt: at }
    let edit: EditSnapshot
    try {
      edit = await this.#options.edit.read(threadId)
      if (!edit.doc.layers.some((layer) => !layer.hidden)) throw new EditProblem(say().noLayers)
      const wanted = `${safeName(await this.#options.title())} ${stamp(at)}`
      this.#active.name = await freeName(request.target === 'folder' ? root : null, wanted)
    } catch (error) {
      this.#active = null
      this.#abort = null
      if (error instanceof EditProblem) return refuse(error.message)
      throw error
    }
    const before = this.#running
    this.#last = null
    this.#running = before.then(() => this.#run(edit, root, abort.signal))
    return { ok: true, state: await this.state() }
  }

  async #run(edit: EditSnapshot, root: string, signal: AbortSignal) {
    const job = this.#active
    if (!job) return
    const { workDir } = this.#options
    const stage = path.join(workDir, 'draft')
    const tempDir = path.join(workDir, 'temp')
    const result: JianyingResult = {
      id: job.id,
      name: job.name,
      target: job.target,
      at: 0,
      state: 'done',
      error: null,
      root,
      size: 0,
      notes: [],
    }
    try {
      await this.#clear()
      await mkdir(stage, { recursive: true })
      await mkdir(tempDir, { recursive: true })
      signal.throwIfAborted()
      result.notes = await (this.#options.build ?? buildDraft)({
        edit,
        name: job.name,
        stage,
        tempDir,
        signal,
        folder: { root: draftRootOf(root) ?? root, path: `${draftRootOf(root) ?? root}/${job.name}` },
        now: job.startedAt,
        onProgress: (step, done, total) => Object.assign(job, { step, done, total }),
      })
      signal.throwIfAborted()
      result.size = await sizeOf(stage)
      if (job.target === 'folder') await moveDraft(stage, root, job.name)
    } catch (error) {
      result.state = signal.aborted ? 'canceled' : 'failed'
      result.notes = []
      result.error = signal.aborted ? null : (error as Error).message
      if (!signal.aborted && !(error instanceof JianyingProblem))
        this.#options.log(`jianying: ${(error as Error).stack ?? String(error)}`)
      await rm(stage, { recursive: true, force: true }).catch(() => {})
    }
    await rm(tempDir, { recursive: true, force: true }).catch(() => {})
    result.at = this.#now()
    this.#last = result
    this.#active = null
    this.#abort = null
  }

  cancel() {
    this.#abort?.abort()
  }

  async settle(ms: number, signal?: AbortSignal) {
    const end = Date.now() + ms
    while (this.#active && Date.now() < end && !signal?.aborted)
      await new Promise((resolve) => setTimeout(resolve, 200))
    return this.state()
  }

  async zip(id: string): Promise<{ name: string; size: number | null; body: Readable } | null> {
    const last = this.#last
    if (last?.id !== id || last.state !== 'done' || last.target !== 'zip' || this.#active) return null
    const stage = path.join(this.#options.workDir, 'draft')
    const entries = await readdir(stage, { withFileTypes: true, recursive: true }).catch(() => null)
    if (!entries) return null
    const zip = new yazl.ZipFile()
    for (const entry of entries) {
      if (!entry.isFile()) continue
      const file = path.join(entry.parentPath, entry.name)
      const inside = path.relative(stage, file).split(path.sep).join('/')
      zip.addFile(file, `${last.name}/${inside}`, { compress: false, mtime: new Date(last.at) })
    }
    const size = await new Promise<number>((resolve) =>
      (zip.end as (options: object, done: (size: number) => void) => void)({}, resolve),
    )
    return { name: `${last.name}.zip`, size: size >= 0 ? size : null, body: zip.outputStream as Readable }
  }

  async close() {
    this.#closed = true
    this.cancel()
    await this.#running
    await this.#clear()
  }
}
