import type { AssetBrief, EditDoc, Engine, EngineCandidate, PullMethod, SourceLocation, WebVideo } from '@dfs/contracts'
import type { RendersState } from './renders.ts'

export type EditResponse = { ok: true; doc: EditDoc; revision: string; video: WebVideo } | { ok: false; error: string }

export type EditSaveResponse =
  | { ok: true; doc: EditDoc; revision: string; video: WebVideo; extended: boolean }
  | { ok: false; conflict: boolean; error: string }

export type RoughCutResponse = EditSaveResponse & { notes: string[] }

export type PackageManager = 'pnpm' | 'yarn' | 'bun' | 'npm'

export type RepoProblemCode = 'missing-dir' | 'not-a-directory' | 'not-remotion' | 'no-entry'

export interface RepoProblem {
  code: RepoProblemCode
  repoDir: string
  message: string
}

export interface RemotionVersions {
  project: string | null
  editor: string
  mismatch: boolean
}

export interface DependencyState {
  installed: boolean
  missing: string[]
}

export interface ProjectInfo {
  id: string
  name: string
  repoDir: string
  remotionDir: string
  entry: string
  entryPath: string
  staticPath: string
  originalStaticPath: string
  repoFilesPath: string
  publicDir: string
  publicFiles?: string[]
  packageManager: PackageManager
  packageHash: string
  remotion: RemotionVersions
  dependencies: DependencyState
}

export type MediaProject = Pick<
  ProjectInfo,
  'id' | 'repoDir' | 'remotionDir' | 'publicDir' | 'publicFiles' | 'staticPath' | 'originalStaticPath' | 'repoFilesPath'
> & { frameDir?: string }

export type ProjectResponse = { ok: true; project: ProjectInfo } | { ok: false; problem: RepoProblem }

export type InstallState = 'idle' | 'running' | 'succeeded' | 'failed'

export interface InstallStatus {
  version?: string
  state: InstallState
  command: string
  log: string
  exitCode: number | null
}

export const MEDIA_KINDS = ['font', 'image', 'audio', 'video'] as const
export type MediaKind = (typeof MEDIA_KINDS)[number]

export interface CompressionFailure {
  path: string
  error: string
}

export interface CompressionKindCount {
  total: number
  ready: number
}

export interface CompressionStatus {
  enabled: boolean
  scanning: boolean
  total: number
  ready: number
  running: string[]
  queued: number
  pending: string[]
  failed: CompressionFailure[]
  kinds: Record<MediaKind, CompressionKindCount>
}

export interface TypeDiagnostic {
  file: string | null
  line: number | null
  column: number | null
  code: string
  message: string
}

export type TypecheckOutcome =
  | { kind: 'passed' }
  | { kind: 'errors'; total: number; diagnostics: TypeDiagnostic[] }
  | { kind: 'crashed'; message: string }

export interface TypecheckResult {
  outcome: TypecheckOutcome
  finishedAt: number
  durationMs: number
}

export interface TypecheckStatus {
  available: boolean
  unavailableReason: string | null
  running: boolean
  last: TypecheckResult | null
}

export const PREVIEW_SOURCES = ['compressed', 'original'] as const
export type PreviewSource = (typeof PREVIEW_SOURCES)[number]

export interface EditorSettings {
  compress: boolean
  videoWidth: number
  videoBitrate: number
  audioBitrate: number
  imageMaxSide: number
  compressConcurrency: number
  localCacheMaxMB: number
  localCacheMaxDays: number
  timelineThumbnails: boolean
  timelineWaveforms: boolean
  frameMaxSide: number
  previewSource: PreviewSource
}

export type ProjectAssetState = 'present' | 'mismatch' | 'queued' | 'pulling' | 'failed' | 'unknown' | 'waiting'

export type { PullMethod }

export interface ProjectAssetEntry {
  index: number
  id: string
  path: string
  publicPath: string | null
  state: ProjectAssetState
  bytes: number
  total: number | null
  error: string | null
  method: PullMethod | null
  asset: AssetBrief | null
}

export type ProjectAssetsAvailability = 'ok' | 'broken' | 'readonly'

export type LibraryConnection = 'ok' | 'unreachable' | 'standalone'

export interface ProjectAssetProblem {
  index: number
  id: string | null
  path: string | null
  reason: string
}

export interface ProjectAssetsState {
  available: ProjectAssetsAvailability
  reason: string | null
  file: string | null
  entries: ProjectAssetEntry[]
  problems: ProjectAssetProblem[]
  publicDir?: string | null
  library: LibraryConnection
  libraryError: string | null
}

export interface EngineEntry {
  engine: Engine
  dir: string
  path: string
}

export interface EnginesState {
  revision: string
  base: string
  project: EngineEntry | null
  problem: string | null
  canChoose: boolean
}

export interface EngineOption extends EngineCandidate {
  version: string
}

export interface EngineChange {
  engine: Engine
  dir: string
  revision: string
  source: string | null
  version: string | null
}

export interface PreparedEngine {
  id: string
  probe: { script: string; publicFiles: string[] } | null
}

export interface EngineChoices {
  source: string | null
  candidates: EngineOption[]
}

export interface HyperframesIssue {
  missingScript?: string
  file: string
  line: number | null
  column: number | null
  message: string
}

export interface FrameDependencies {
  missing: string[]
  scripts: string[]
  action: { version: string; command: string; manager: 'npm' | 'pnpm'; file: string } | null
  problem: 'lock' | 'manifest' | 'metadata' | 'manual' | 'tool' | 'existing' | 'unsafe' | null
  manager?: PackageManager
}

export interface HyperframesInfo {
  dependencies?: FrameDependencies
  engine: Engine
  video: WebVideo | null
  id: string
  name: string
  dir: string
  repoDir: string
  versions: { project: string[]; editor: string } | null
  issues: HyperframesIssue[]
  effect?: EffectSiteInfo
}

export interface EffectSiteInfo {
  id: string
  draft: boolean
  name: string
  version: number | null
}

export type HyperframesResponse = { ok: true; project: HyperframesInfo } | { ok: false; message: string }

export interface SandboxPassResponse {
  pass: string
  renewed: boolean
  path: string
}

export interface LocateRequest {
  lines: string[]
}

export type LocateResponse = { file: string; line: number } | null

export interface ElementRef {
  file: string | null
  tag: string
  selector: string | null
  before: number
  anchor: number | null
  path: number[]
}

export const ELEMENT_REF_LIMIT = 64

export interface ElementsRequest {
  elements: ElementRef[]
}

export interface ElementsResponse {
  at: (SourceLocation | null)[]
}

export type MediaTagName = 'video' | 'audio' | 'img'

export interface MediaTag {
  file: string
  line: number
  column: number
  tag: MediaTagName
  id: string | null
  src: string | null
  muted: boolean
}

export interface MediaTagsResponse {
  tags: MediaTag[]
}

export type ServerEvent =
  | { type: 'engines'; state: EnginesState }
  | { type: 'hyperframes'; dir: string; files: string[] }
  | { type: 'assets'; state: ProjectAssetsState }
  | { type: 'compression'; status: CompressionStatus }
  | { type: 'settings'; settings: EditorSettings }
  | { type: 'install'; status: InstallStatus }
  | { type: 'typecheck'; status: TypecheckStatus }
  | { type: 'package'; hash: string }
  | { type: 'public'; files: Record<string, number>; sourceChanged?: boolean }
  | { type: 'source'; files: string[] }
  | { type: 'renders'; state: RendersState }
  | { type: 'publishing'; renderId: string; at: number }
  | { type: 'frame-compression'; dir: string; status: CompressionStatus }
  | { type: 'frame-public'; dir: string; files: Record<string, number>; sourceChanged?: boolean }

export type ServerEventType = ServerEvent['type']

export type CompressedState = 'ready' | 'pending' | 'failed' | 'original' | 'off'

export interface StillFailure {
  ok: false
  error: string
}

export interface MediaInfo {
  path: string
  size: number
  duration: number | null
  width: number | null
  height: number | null
  fps: number | null
  videoCodec: string | null
  audioCodec: string | null
  hasVideo: boolean
  hasAudio: boolean
  compressed: CompressedState
}

export type MediaRoot = 'public' | 'repo'

export const PEAKS_PER_SECOND = 100
export const THUMBNAIL_TILE_WIDTH = 128
export const THUMBNAIL_TILE_HEIGHT = 72
export const MAX_THUMBNAIL_TILES = 32

export const PLUGIN_API_VERSION = 2
