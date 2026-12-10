import type { ProbeFrame } from './probe.ts'

export const FRAME_TIMEOUT_MS = 30_000
export const JPEG_QUALITY = 80
export const DEFAULT_COMPOSITION = 'Main'

export interface CompositionInfo {
  id: string
  width: number
  height: number
  fps: number
  durationInFrames: number
}

export interface BundleProblem {
  file: string | null
  line: number | null
  column: number | null
  message: string
}

export type FrameTarget = { frame: number } | { seconds: number }

export type FrameOutcome =
  | { frame: number; ok: true; jpeg: Uint8Array; width: number; height: number }
  | { frame: number | null; ok: false; target: FrameTarget; error: string }

export type WorkerFailure =
  | { kind: 'dependencies'; message: string }
  | { kind: 'bundle'; message: string; problems: BundleProblem[] }
  | { kind: 'composition'; message: string }
  | { kind: 'render'; message: string }

export interface BundleRequest {
  kind: 'bundle'
  entryFile: string
  probeFile: string | null
  remotionDir: string
  publicDir: string
  outDir: string
  webpackCacheDir: string
}

export interface CompositionsRequest {
  kind: 'compositions'
  serveUrl: string
}

export interface StillsRequest {
  kind: 'stills'
  serveUrl: string
  composition: string | null
  targets: FrameTarget[]
  maxSide: number
  jpegQuality: number
  frameTimeoutMs: number
}

export interface CompositionRequest {
  serveUrl: string
  composition: string | null
  frameTimeoutMs: number
}

export interface CheckSpansRequest extends CompositionRequest {
  kind: 'check-spans'
  everySeconds: number
}

export interface CheckRenderRequest extends CompositionRequest {
  kind: 'check-render'
  firstFrame: number
  lastFrame: number
  every: number
  layout: boolean
  scale: number
  video: string | null
  audio: string | null
}

export type WorkerRequest = BundleRequest | CompositionsRequest | StillsRequest | CheckSpansRequest | CheckRenderRequest

export interface StillsResult {
  composition: CompositionInfo
  frames: FrameOutcome[]
}

export interface CheckCapture {
  composition: CompositionInfo
  frames: ProbeFrame[]
  probed: boolean
}

export interface WorkerResults {
  bundle: { ok: true }
  compositions: CompositionInfo[]
  stills: StillsResult
  'check-spans': CheckCapture
  'check-render': CheckCapture
}

export type WorkerMessage = { id: number; request: WorkerRequest } | { id: number; kind: 'close' }

export type WorkerReply =
  | { id: number; ok: true; result: WorkerResults[WorkerRequest['kind']] }
  | { id: number; ok: false; failure: WorkerFailure }
