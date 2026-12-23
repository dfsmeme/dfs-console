import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm } from 'node:fs/promises'
import path from 'node:path'
import { TOPICS_PLUGIN_ID, type TopicBrief, TopicBriefResponse, topicBriefPath } from '@dfs/contracts'
import type { RenderRecord } from '../../shared/renders.ts'
import type { HostClient } from '../host-client.ts'
import type { PanelsSource } from '../panels.ts'

const FRAMES = 6
const FRAME_SIDE = 1280
const FRAME_TIMEOUT_MS = 30_000
const BRIEF_TIMEOUT_MS = 8000

export interface FilmFrame {
  seconds: number
  file: string
  jpeg: Buffer
}

export type BriefAnswer = { brief: TopicBrief | null; problem: string | null }

export async function readTopicBrief(host: HostClient | null, projectId: string | null): Promise<BriefAnswer> {
  if (!host || !projectId) return { brief: null, problem: null }
  try {
    const body = await host.json<unknown>(null, TOPICS_PLUGIN_ID, topicBriefPath(projectId), {
      signal: AbortSignal.timeout(BRIEF_TIMEOUT_MS),
    })
    const { brief } = TopicBriefResponse.parse(body)
    return { brief: brief?.projectId === projectId ? brief : null, problem: null }
  } catch (error) {
    return { brief: null, problem: (error as Error).message.slice(0, 200) }
  }
}

export async function spokenLines(panels: PanelsSource): Promise<string[]> {
  const answer = await panels().catch(() => null)
  if (!answer?.ok) return []
  return answer.board.panels.flatMap((panel) => panel.lines.map((line) => line.text))
}

function grab(video: string, seconds: number, out: string) {
  return new Promise<boolean>((resolve) => {
    execFile(
      'ffmpeg',
      [
        ...['-v', 'error', '-y', '-ss', seconds.toFixed(3), '-i', video, '-frames:v', '1'],
        ...['-vf', `scale=${FRAME_SIDE}:${FRAME_SIDE}:force_original_aspect_ratio=decrease`],
        ...['-f', 'image2', '-c:v', 'mjpeg', '-q:v', '3', out],
      ],
      { windowsHide: true, timeout: FRAME_TIMEOUT_MS },
      (error) => resolve(!error),
    )
  })
}

export async function filmFrames(video: string | null, record: RenderRecord, dir: string): Promise<FilmFrame[]> {
  const duration = record.media?.duration
  if (!video || !duration) return []
  const folder = path.join(dir, 'frames')
  await mkdir(folder, { recursive: true })
  const frames = await Promise.all(
    Array.from({ length: FRAMES }, async (_, index) => {
      const seconds = (duration * (index + 0.5)) / FRAMES
      const file = path.join(folder, `${index + 1}.jpg`)
      const known = await readFile(file).catch(() => null)
      if (known?.length) return { seconds, file, jpeg: known }
      const temp = `${file}.${randomUUID()}.tmp`
      if (!(await grab(video, seconds, temp))) {
        await rm(temp, { force: true })
        return null
      }
      await rename(temp, file)
      return { seconds, file, jpeg: await readFile(file) }
    }),
  )
  return frames.filter((frame) => frame !== null)
}
