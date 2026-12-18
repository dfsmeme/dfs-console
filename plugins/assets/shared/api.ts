import type {
  AssetKind,
  AssetSummary,
  AssignCollectionsBody,
  CollectionName,
  CollectionResponse,
  UploadPatchResponse as ContractUploadPatchResponse,
  LocalizedText,
  PullMethod,
  UnansweredUses,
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
export {
  UPLOAD_CHUNK_LIMIT,
  UPLOAD_OFFSET_HEADER,
  UPLOAD_SAMPLE_BYTES,
  UPLOAD_SENDER_HEADER,
  UPLOAD_SIZE_LIMIT,
} from '@dfs/contracts'
export type { AssetKind, AssetSummary, AssignCollectionsBody, CollectionName, CollectionResponse }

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
  favorite: boolean
  collections: string[]
}

export interface AssetUse {
  projectId: string
  projectName: string | null
  projectDir: string | null
  path: string
}

export interface AssetItemUse {
  assetId: string
  projectId: string
  projectName: string | null
  projectDir: string | null
  plugin: string
  kind: string
  kindName: LocalizedText
  itemId: string
  code: string | null
  name: string
}

export interface AssetUsesResponse {
  uses: AssetItemUse[]
  unanswered: UnansweredUses[]
  projectNamesKnown: boolean
}

export interface ProjectUses {
  ids: string[]
  unanswered: UnansweredUses[]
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

export const ASSET_SHOWS = ['favorites', 'loose', 'unused'] as const

export type AssetShow = (typeof ASSET_SHOWS)[number]

export interface LibraryFacets {
  all: number
  favorites: number
  loose: number
  collections: Record<string, number>
  kinds: Record<string, number>
  projects: Record<string, number>
}

export interface AssetList {
  facets: LibraryFacets
  collections: CollectionName[]
  unanswered: UnansweredUses[]
  assets: AssetItem[]
  total: number
  libraryTotal: number
  projects: ProjectOption[]
  currentProject: ProjectRefName | null
  projectNamesKnown: boolean
}

export type AssetEditResponse = { ok: true; asset: AssetDetail } | { ok: false; error: string }

export interface UnusedCount {
  count: number
  unanswered: UnansweredUses[]
}

export interface DeletePlan {
  free: string[]
  renders: string[]
  used: AssetUsesResponse
  locked: { id: string; name: string; usedBy: AssetUse[] }[]
  names: Record<string, string>
}

export interface AssetsDeleteResponse {
  deleted: string[]
  kept: { id: string; name: string; error: string }[]
}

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

export const PLUGIN_API_VERSION = 3

export interface RemoteAssetItem {
  ref: string
  machine: string
  machineName: string
  id: string
  name: string
  kind: AssetKind
  mimeType: string
  size: number
  duration: number | null
  width: number | null
  height: number | null
  uploadedAt: number
  hash: string
  ext: string
  thumbnail: boolean
}

export interface RemoteMachineAssets {
  machine: string
  name: string
  fingerprint?: string | null
  sameName?: boolean
  online: boolean
  stale: boolean
  seenAt: number | null
  error: string | null
  assets: RemoteAssetItem[]
  total: number
}

export interface RemoteAssetsResponse {
  machines: RemoteMachineAssets[]
}

export type RemotePreviewStatus =
  | { state: 'ready'; media: 'video' | 'audio'; seconds: number | null; cut: boolean }
  | { state: 'making' }
  | { state: 'failed'; reason: string; code?: 'not-shared' }
