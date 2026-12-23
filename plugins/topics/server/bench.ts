import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { copyOf } from '@dfs/contracts'
import { filmBrowser } from '@dfs/plugin-server/render-browser'
import type { TestRecord, TestStep } from '../shared/api.ts'
import { benchCopy } from './copy/bench.ts'
import { type DesktopOptions, DesktopScreen } from './desktop-screen.ts'
import { newId } from './ids.ts'
import { Recorder, recordedAt } from './recording.ts'
import { type BenchAction, BenchError, type Look, type Screen, VIEW } from './screen.ts'
import { WebScreen } from './web-screen.ts'

export const TEST_IDLE_MS = 15 * 60_000
export const TESTS_AT_ONCE = 2
export const STEPS_LIMIT = 200
const SETTLE_QUIET_MS = 700
const SETTLE_LIMIT_MS = 12_000
const REMOVE = { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }

export type BenchTarget = { url: string } | { app: string; files: readonly string[]; projectDir: string }

export interface Seen extends Look {
  id: string
}

interface Step {
  action: string
  result: string
  time: number
}

interface Session {
  id: string
  projectId: string
  outlineId: string
  goal: string
  screen: Screen
  recorder: Recorder
  dir: string
  steps: Step[]
  lastFrame: number
  busy: boolean
  idle: NodeJS.Timeout | null
  file: string | null
}

export interface BenchOptions {
  browser?: () => string | null
  desktop?: DesktopOptions
  idleMs?: number
}

export class Bench {
  readonly #sessions = new Map<string, Session>()
  readonly #browser: () => string | null
  readonly #desktop: DesktopOptions
  readonly #idleMs: number
  #opening = 0

  constructor(options: BenchOptions = {}) {
    this.#browser = options.browser ?? filmBrowser
    this.#desktop = options.desktop ?? {}
    this.#idleMs = options.idleMs ?? TEST_IDLE_MS
  }

  get busy() {
    return this.#sessions.size > 0
  }

  #session(projectId: string, id: string) {
    const session = this.#sessions.get(id)
    if (!session || session.projectId !== projectId) throw new BenchError(copyOf(benchCopy).gone)
    return session
  }

  outlineOf(projectId: string, id: string) {
    return this.#session(projectId, id).outlineId
  }

  #screen(target: BenchTarget): Promise<Screen> {
    return 'url' in target
      ? WebScreen.open(this.#browser(), target.url)
      : DesktopScreen.open(target, target.projectDir, this.#desktop)
  }

  async open(projectId: string, outlineId: string, goal: string, target: BenchTarget): Promise<Seen> {
    if (this.#sessions.size + this.#opening >= TESTS_AT_ONCE)
      throw new BenchError(copyOf(benchCopy).tooMany(TESTS_AT_ONCE))
    this.#opening += 1
    let screen: Screen | null = null
    let dir: string | null = null
    let recorder: Recorder | null = null
    try {
      screen = await this.#screen(target)
      dir = await mkdtemp(path.join(tmpdir(), 'dfs-topics-frames-'))
      recorder = new Recorder(dir)
      const session: Session = {
        id: newId('tst'),
        projectId,
        outlineId,
        goal,
        screen,
        recorder,
        dir,
        steps: [],
        lastFrame: Date.now(),
        busy: false,
        idle: null,
        file: null,
      }
      const time = Date.now() / 1000
      const action = await screen.start((data, at) => {
        if (session.recorder.add(data, at)) session.lastFrame = Date.now()
      })
      await this.#settle(session)
      const seen = await this.#look(session)
      session.steps.push({ action, result: seen.title || seen.url, time })
      session.recorder.rest()
      this.#sessions.set(session.id, session)
      this.#touch(session)
      return seen
    } catch (error) {
      await screen?.close()
      await recorder?.written()
      if (dir) await rm(dir, REMOVE)
      throw error
    } finally {
      this.#opening -= 1
    }
  }

  async #look(session: Session): Promise<Seen> {
    return { id: session.id, ...(await session.screen.look()) }
  }

  #touch(session: Session) {
    if (session.idle) clearTimeout(session.idle)
    session.idle = setTimeout(() => void this.#discard(session), this.#idleMs)
    session.idle.unref()
  }

  async #settle(session: Session) {
    const until = Date.now() + SETTLE_LIMIT_MS
    session.lastFrame = Date.now()
    while (Date.now() < until && Date.now() - session.lastFrame < SETTLE_QUIET_MS) await sleep(100)
  }

  async act(projectId: string, id: string, input: BenchAction): Promise<Seen> {
    const copy = copyOf(benchCopy)
    const session = this.#session(projectId, id)
    if (session.busy) throw new BenchError(copy.busy)
    if (session.screen.closed) throw new BenchError(copy.gone)
    if (session.steps.length >= STEPS_LIMIT) throw new BenchError(copy.tooManySteps(STEPS_LIMIT))
    session.busy = true
    try {
      const time = Date.now() / 1000
      session.recorder.wake(time)
      const done = await session.screen.perform(input)
      await this.#settle(session)
      const seen = await this.#look(session)
      session.steps.push({ action: `${input.why.trim()}${copy.detail(done)}`, result: seen.title || seen.url, time })
      return seen
    } finally {
      session.recorder.rest()
      session.busy = false
      this.#touch(session)
    }
  }

  async finish(
    projectId: string,
    id: string,
    results: readonly string[],
    conclusion: string,
    passed: boolean,
    output: (id: string) => Promise<string>,
  ): Promise<{ file: string; test: TestRecord }> {
    const copy = copyOf(benchCopy)
    const session = this.#session(projectId, id)
    if (session.busy) throw new BenchError(copy.busy)
    if (passed && session.steps.length < 2) throw new BenchError(copy.noSteps)
    if (results.length !== session.steps.length)
      throw new BenchError(
        copy.stepResults(
          session.steps.length,
          session.steps.map((step) => step.action),
        ),
      )
    session.busy = true
    try {
      if (!session.file) {
        await session.screen.still()
        session.recorder.wake(Date.now() / 1000)
        if (!session.recorder.frames.length) throw new BenchError(copy.noFrames)
        const file = await output(session.id)
        try {
          await session.recorder.save(file, VIEW.width * VIEW.scale, VIEW.height * VIEW.scale)
        } catch (error) {
          await rm(file, { force: true })
          throw new BenchError(copy.notSaved((error as Error).message.split('\n')[0] ?? ''))
        }
        session.file = file
        await session.screen.close()
      }
      const { frames } = session.recorder
      const steps: TestStep[] = session.steps.map((step, at) => ({
        action: step.action,
        result: results[at]?.trim() || step.result,
        at: Math.round(recordedAt(frames, step.time) * 10) / 10,
      }))
      return {
        file: session.file,
        test: {
          goal: session.goal,
          ...session.screen.target,
          conclusion,
          passed,
          seconds: Math.round(session.recorder.seconds * 10) / 10,
          steps,
        },
      }
    } finally {
      session.busy = false
      this.#touch(session)
    }
  }

  async #discard(session: Session) {
    this.#sessions.delete(session.id)
    if (session.idle) clearTimeout(session.idle)
    await session.screen.close()
    await session.recorder.written()
    await rm(session.dir, REMOVE)
  }

  async done(projectId: string, id: string) {
    await this.#discard(this.#session(projectId, id))
  }

  async close() {
    await Promise.all([...this.#sessions.values()].map((session) => this.#discard(session)))
  }
}
