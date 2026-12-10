import type { Chunk } from './shots.ts'
import type { AudioClip, ChunkCapture, Discovery } from './types.ts'

export const LAYOUT_SECONDS = 0.25
export const SPAN_SCAN_SECONDS = 0.5

export interface CaptureNeeds {
  video: boolean
  audio: boolean
  layout: boolean
}

export interface CaptureRequest {
  chunk: Chunk
  index: number
  needs: CaptureNeeds
  dir: string
  signal: AbortSignal
  timeoutMs: number
}

export interface ClipList {
  clips: AudioClip[]
  notes: string[]
}

export interface CheckSession {
  readonly label: string
  discover(signal: AbortSignal, timeoutMs: number): Promise<Discovery>
  capture(request: CaptureRequest): Promise<ChunkCapture>
  clips(): Promise<ClipList>
  close(): Promise<void>
}

export class CheckFailure extends Error {}

export function failureText(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}
