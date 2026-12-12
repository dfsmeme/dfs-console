import type {
  AssetKind,
  AssetSummary,
  UploadPatchResponse as ContractUploadPatchResponse,
  PullMethod,
  UploadEvent,
} from '@dfs/contracts'

export type {
  CreateUploadBatchBody,
  CreateUploadBatchResponse,
  UploadBatchesResponse,
  UploadBatchItemsResponse,
  UploadBatchSummary,
  UploadClaimResponse,
  UploadEvent,
  UploadFailure,
  UploadItemInput,
  UploadSession,
  UploadState,
} from '@dfs/contracts'
export { UPLOAD_CHUNK_LIMIT, UPLOAD_OFFSET_HEADER, UPLOAD_SAMPLE_BYTES, UPLOAD_SIZE_LIMIT } from '@dfs/contracts'
export type { AssetKind, AssetSummary }

export type DerivedState = 'none' | 'pending' | 'running' | 'ready' | 'failed'

export interface DerivedStatus {
  thumbnail: DerivedState
  waveform: DerivedState
  preview: DerivedState
  previewProgress: number | null
  previewError: string | null
}

export interface MediaTags {
  make: string | null
  model: string | null
  encoder: string | null
  software: string | null
  android: boolean
}

export interface MediaInfo {
  format: string | null
  duration: number | null
  width: number | null
  height: number | null
  fps: number | null
  videoCodec: string | null
  audioCodec: string | null
  pixelFormat: string | null
  bitrate: number | null
  audioChannels: number | null
  sampleRate: number | null
  rotation: number
  hasVideo: boolean
  hasAudio: boolean
  tags: MediaTags
}

export type MediaClass = 'video' | 'audio' | 'image' | 'other'

export interface ProjectLabel {
  name: string
  dir: string | null
}

export interface AssetItem extends AssetSummary {
  folderPath: string | null
  media: MediaClass
  projectName: string | null
  projectDir: string | null
  imported: boolean
  originalPlayable: boolean
  derived: DerivedStatus
}

export interface AssetUse {
  projectId: string
  projectName: string | null
  projectDir: string | null
  path: string
}

export interface ProjectRefName {
  id: string
  name: string | null
  dir: string | null
}

export interface RenderOriginView {
  projectId: string
  project: ProjectRefName
  round: number
  composition: string
  note: string
  renderedAt: number
}

export interface AssetDetail extends AssetItem {
  info: MediaInfo
  sourcePath: string | null
  projects: ProjectRefName[]
  usedBy: AssetUse[]
  renders: RenderOriginView[]
  projectNamesKnown: boolean
}

export interface ProjectOption extends ProjectRefName {
  count: number
}

export interface AssetList {
  assets: AssetItem[]
  total: number
  libraryTotal: number
  projects: ProjectOption[]
  currentProject: ProjectRefName | null
  projectNamesKnown: boolean
}

export type AssetEditResponse = { ok: true; asset: AssetDetail } | { ok: false; error: string }

export type AssetDeleteResponse = { ok: true } | { ok: false; error: string; usedBy: AssetUse[] }

export type UploadPatchResponse = ContractUploadPatchResponse<AssetItem>

export type ImportSkipKind = 'not-media' | 'duplicate' | 'problem'

export interface ImportSkip {
  path: string
  kind: ImportSkipKind
  reason: string
}

export type ImportState = 'scanning' | 'importing' | 'waiting' | 'done' | 'failed' | 'cancelled'

export interface ImportJob {
  id: string
  dir: string
  projectId: string | null
  state: ImportState
  found: number
  processed: number
  bytesDone: number
  bytesTotal: number
  current: string | null
  imported: { id: string; name: string }[]
  linked: { id: string; name: string; path: string }[]
  skipped: ImportSkip[]
  error: string | null
  startedAt: number
  endedAt: number | null
  seen: boolean
}

export interface ImportEstimate {
  dir: string
  files: number
  bytes: number
  more: boolean
}

export type StartImportResponse = { ok: true; job: ImportJob } | { ok: false; error: string; large?: ImportEstimate }

export interface BrowseEntry {
  name: string
  path: string
}

export type BrowseResponse =
  | {
      ok: true
      dir: string
      parent: string | null
      home: string
      entries: BrowseEntry[]
      truncated: boolean
      media: number
      more: boolean
    }
  | { ok: false; error: string }

export interface AssetsSettings {
  previewWidth: number
  previewBitrate: number
}

export type ServerEvent =
  | UploadEvent
  | { type: 'library'; revision: number }
  | { type: 'derived'; id: string; derived: DerivedStatus }
  | { type: 'import'; job: ImportJob | null }
  | { type: 'storage'; moving: boolean }
  | {
      type: 'pull'
      projectId: string
      assetId: string
      path: string
      pulled: boolean
      method: PullMethod | null
      error: string | null
    }

export type ServerEventType = ServerEvent['type']

export const WAVEFORM_PEAKS = 800
