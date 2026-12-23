import path from 'node:path'
import type { Engine, EngineProject } from '@dfs/contracts'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import { stillsText } from '../agent-text/stills.ts'
import { describeFailure } from '../frames/bundle-problems.ts'
import type { FrameGrab, GrabRequest } from '../frames/grabber.ts'
import { hyperframesStills, webStills } from '../hyperframes-stills.ts'
import { hyperframesRoot, webRoot } from '../renders/engine.ts'
import { FRAME_LONG_SIDE, jpegOf, type Stills } from './capture.ts'
import type { RemotionVariants } from './variants.ts'

const say = () => agentCopy(stillsText)

const REMOTION_BATCH = 2

type StillImage = { data: Uint8Array; mimeType: 'image/jpeg' | 'image/png' }

export type FrameShot =
  | { ok: true; image: StillImage; frame: number | null }
  | { ok: false; error: string; frame: number | null }

type EngineFrames = { ok: true; composition: string; frames: FrameShot[] } | { ok: false; error: string }

interface FramesRequest {
  seconds: readonly number[]
  composition: string | null
  maxSide: number
  workDir: string
}

export interface RemotionGrabber {
  grab(request: GrabRequest): Promise<FrameGrab>
}

function round(value: number) {
  return Number(value.toFixed(3))
}

async function remotionFrames(grabber: RemotionGrabber, request: FramesRequest): Promise<EngineFrames> {
  const batches: number[][] = []
  for (let at = 0; at < request.seconds.length; at += REMOTION_BATCH)
    batches.push(request.seconds.slice(at, at + REMOTION_BATCH))
  const results = await Promise.all(
    batches.map((batch) =>
      grabber.grab({
        composition: request.composition,
        targets: batch.map((seconds) => ({ seconds })),
        maxSide: request.maxSide,
      }),
    ),
  )
  const frames: FrameShot[] = []
  let heading = ''
  for (const result of results) {
    if (!result.ok) return { ok: false, error: describeFailure(result.failure) }
    const { composition } = result
    heading = say().k5(
      composition.id,
      composition.width,
      composition.height,
      composition.fps,
      composition.durationInFrames,
      round(composition.durationInFrames / composition.fps),
    )
    for (const outcome of result.frames)
      frames.push(
        outcome.ok
          ? { ok: true, image: { data: outcome.jpeg, mimeType: 'image/jpeg' }, frame: outcome.frame }
          : { ok: false, error: outcome.error, frame: outcome.frame },
      )
  }
  return { ok: true, composition: heading, frames }
}

async function shotsOf(
  engine: Engine,
  engineDir: string,
  seconds: readonly number[],
  request: FramesRequest,
): Promise<FrameShot[]> {
  const take = engine === 'web' ? webStills : hyperframesStills
  const taken = await take(engineDir, seconds, request.workDir)
  if (taken.ok)
    return Promise.all(
      taken.pngs.map(async (png) => ({ ok: true as const, image: await jpegOf(png, request.maxSide), frame: null })),
    )
  if (seconds.length === 1) return [{ ok: false, error: taken.error, frame: null }]
  const one: FrameShot[] = []
  for (const value of seconds) one.push(...(await shotsOf(engine, engineDir, [value], request)))
  return one
}

async function pageFrames(engine: Engine, engineDir: string, request: FramesRequest): Promise<EngineFrames> {
  if (request.composition) return { ok: false, error: say().k4 }
  const root = engine === 'web' ? webRoot(engineDir) : hyperframesRoot(engineDir)
  const duration = root && root.durationInFrames > 0 ? root.durationInFrames / root.fps : null
  const heading = root
    ? say().k6(root.width, root.height, root.fps, duration ? say().k3(round(duration)) : '')
    : say().k2
  const inside = request.seconds.filter((value) => duration === null || value < duration)
  const taken = inside.length ? await shotsOf(engine, engineDir, inside, request) : []
  let next = 0
  const frames = request.seconds.map((value): FrameShot => {
    if (duration !== null && value >= duration)
      return { ok: false, error: say().k1(value, round(duration)), frame: null }
    return taken[next++] ?? { ok: false, error: say().k0, frame: null }
  })
  return { ok: true, composition: heading, frames }
}

export async function engineFrames(
  project: EngineProject,
  root: string,
  request: FramesRequest,
  openRemotion: () => Promise<RemotionGrabber | string> | RemotionGrabber | string,
): Promise<EngineFrames> {
  switch (project.engine) {
    case 'web':
    case 'hyperframes':
      return pageFrames(project.engine, path.join(root, project.dir), request)
    case 'remotion': {
      const grabber = await openRemotion()
      return typeof grabber === 'string' ? { ok: false, error: grabber } : remotionFrames(grabber, request)
    }
  }
}

export function engineStills(variants: Pick<RemotionVariants, 'open'>) {
  return async (project: EngineProject, root: string, seconds: readonly number[], workDir: string): Promise<Stills> => {
    const request = { seconds, composition: null, maxSide: FRAME_LONG_SIDE, workDir }
    const taken = await engineFrames(project, root, request, () => {
      const variant = variants.open(root, project)
      return typeof variant === 'string' ? variant : variant.grabber
    })
    if (!taken.ok) return taken
    const images: StillImage[] = []
    for (const frame of taken.frames) {
      if (!frame.ok) return { ok: false, error: frame.error }
      images.push(frame.image)
    }
    return { ok: true, images }
  }
}
