import { existsSync } from 'node:fs'
import { mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { type EngineProject, isRemoteThread } from '@dfs/contracts'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import { framesText } from './agent-text/frames.ts'
import { groupAt, pickScope, type ShotGroup } from './checks/shots.ts'
import {
  type EngineFrames,
  type FrameShot,
  hyperframesFrames,
  type RemotionGrabber,
  remotionFrames,
} from './climb/stills.ts'

const say = () => agentCopy(framesText)

export const GRAB_LIMIT = 16
const SETTLE_BEFORE_END = 0.5
const EDGE = 0.05

export interface GrabArgs {
  composition: string | null
  seconds: number[]
  shots: string[]
}

export type Discovered = { ok: true; groups: ShotGroup[]; duration: number } | { ok: false; error: string }

export type Worktree = { ok: true; dir: string | null } | { ok: false; error: string }

export interface AgentFramesDeps {
  repoDir: string
  project(): EngineProject | null
  worktree(threadId: string): Promise<Worktree>
  remotion(root: string | null, project: EngineProject): Promise<RemotionGrabber | string>
  discover(project: EngineProject, root: string | null, composition: string | null): Promise<Discovered>
  maxSide(): number
  workDir: string
  used?(root: string): void
}

export interface GrabbedFrame {
  seconds: number
  shot: string | null
  result: FrameShot
}

export type Grabbed =
  | { ok: true; composition: string; worktree: string | null; frames: GrabbedFrame[] }
  | { ok: false; error: string }

interface Target {
  seconds: number
  shot: string | null
}

function round3(value: number) {
  return Math.round(value * 1000) / 1000
}

export function shotName(group: ShotGroup) {
  return group.kind === 'shot' ? say().k6(group.number) : group.short
}

export function settleAt(group: Pick<ShotGroup, 'from' | 'to'>, duration: number) {
  const length = group.to - group.from
  const at = length >= SETTLE_BEFORE_END * 2 ? group.to - SETTLE_BEFORE_END : group.from + length / 2
  return round3(Math.min(Math.max(at, 0), Math.max(0, duration - EDGE)))
}

export function shotTargets(groups: readonly ShotGroup[], duration: number, wanted: readonly string[]) {
  const picked = pickScope(groups, wanted)
  if (!picked.ok) return picked
  return {
    ok: true as const,
    targets: picked.groups.map((group): Target => ({ seconds: settleAt(group, duration), shot: shotName(group) })),
  }
}

export class AgentFrames {
  readonly #deps: AgentFramesDeps
  #queue: Promise<unknown> = Promise.resolve()
  #next = 0

  constructor(deps: AgentFramesDeps) {
    this.#deps = deps
  }

  async grab(args: GrabArgs, threadId: string | null): Promise<Grabbed> {
    const project = this.#deps.project()
    if (!project) return { ok: false, error: say().k5 }
    let root: string | null = null
    if (threadId && !isRemoteThread(threadId)) {
      const place = await this.#deps.worktree(threadId)
      if (!place.ok) return place
      root = place.dir
    }
    if (root && !existsSync(path.join(root, project.dir))) return { ok: false, error: say().k4(root, project.dir) }
    if (root && !existsSync(path.join(root, project.dir, 'node_modules')))
      return {
        ok: false,
        error: say().k3(root, project.dir),
      }
    const targets: Target[] = args.seconds.map((seconds) => ({ seconds, shot: null }))
    if (args.shots.length) {
      const found = await this.#deps.discover(project, root, args.composition)
      if (!found.ok) return { ok: false, error: say().k2(found.error) }
      const shots = shotTargets(found.groups, found.duration, args.shots)
      if (!shots.ok) return shots
      for (const target of targets) {
        const group = groupAt(found.groups, target.seconds)
        if (group && group.kind !== 'gap' && group.kind !== 'film') target.shot = shotName(group)
      }
      targets.push(...shots.targets)
    }
    if (targets.length > GRAB_LIMIT) return { ok: false, error: say().k1(GRAB_LIMIT, targets.length) }
    const run = this.#queue.then(() => this.#take(project, root, args.composition, targets))
    this.#queue = run.catch(() => {})
    return run
  }

  async #take(project: EngineProject, root: string | null, composition: string | null, targets: Target[]) {
    const workDir = path.join(this.#deps.workDir, `grab-${this.#next++}`)
    await mkdir(workDir, { recursive: true })
    try {
      const request = {
        seconds: targets.map((target) => target.seconds),
        composition,
        maxSide: this.#deps.maxSide(),
        workDir,
      }
      let taken: EngineFrames
      if (project.engine === 'hyperframes')
        taken = await hyperframesFrames(path.join(root ?? this.#deps.repoDir, project.dir), request)
      else {
        const grabber = await this.#deps.remotion(root, project)
        if (typeof grabber === 'string') return { ok: false as const, error: grabber }
        taken = await remotionFrames(grabber, request)
      }
      if (!taken.ok) return taken
      return {
        ok: true as const,
        composition: taken.composition,
        worktree: root,
        frames: targets.map((target, index) => ({
          ...target,
          result: taken.frames[index] ?? { ok: false as const, error: say().k0, frame: null },
        })),
      }
    } finally {
      await rm(workDir, { recursive: true, force: true }).catch(() => {})
      if (root) this.#deps.used?.(root)
    }
  }
}
