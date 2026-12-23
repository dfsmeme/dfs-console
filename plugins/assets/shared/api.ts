import type {
  AssetKind,
  AssetSummary,
  AssignCollectionsBody,
  CollectionName,
  CollectionResponse,
  UploadPatchResponse as ContractUploadPatchResponse,
  ImportSkip,
  LocalizedText,
  PullMethod,
  ScanFile,
  SourceSelection,
  UnansweredUses,
  UploadEvent,
} from '@dfs/contracts'

export type {
  CreateUploadBatchBody,
  CreateUploadBatchResponse,
  ImportSkip,
  ImportSkipKind,
  SourceScope,
  SourceSelection,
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

export interface AssetItem extends Omit<AssetSummary, 'hash'> {
  onDemand?: boolean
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

export interface ProjectRefs {
  version?: LibraryVersion
  refs: { assetId: string; path: string }[]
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

export type Preservation = 'managed' | 'external' | 'protected' | 'archived'
export type LocationState = 'online' | 'missing' | 'changed' | 'offline' | 'archived' | 'previous' | 'unreadable'
export interface LinkedSource {
  id: string
  root: string
  offline: boolean
  warning: string | null
  added: number
  remaining: number
  missing: number
  changed: number
  projects: { folder: string; projectId: string }[]
}
export type SourceMode = 'used' | 'all' | 'remove'
export type SourceAction =
  | { action: 'link'; selections: SourceSelection[]; projectId: string | null }
  | { action: 'scan'; id: string; relocate?: string; accept?: { path: string; hash: string } }
  | { action: 'plan' | 'confirm'; id: string; mode: SourceMode; version?: string; restore?: boolean }
  | { action: 'detach'; id: string; projectId: string; folder?: string }
export type SourceResponse = StartImportResponse | { ok: true; plan?: SourcePlan }
export interface SourcePlan {
  count: number
  bytes: number
  free: number | null
  protected: number
  unreadable?: number
  canRestore: boolean
  restoreProjects?: string[]
  unknown: boolean
  version: string
}
export interface AssetLocation {
  state?: LocationState
  candidate?: string
  source: string
  root: string
  path: string
}

export interface SourceFolder extends AssetLocation {
  count: number
}

export interface AssetDetail extends AssetItem {
  hash: string
  preservation?: Preservation
  associations?: string[]
  locations?: AssetLocation[]
  available?: boolean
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

export interface LibraryVersion {
  run: string
  revision: number
  derived: number
}

export interface AssetProbe
  extends Pick<AssetItem, 'id' | 'kind' | 'media' | 'duration' | 'width' | 'height' | 'originalPlayable' | 'derived'> {
  previousKind: AssetKind
}

export interface AssetList {
  version?: LibraryVersion
  sources?: LinkedSource[]
  folders?: SourceFolder[]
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

export interface AssetDetailResponse {
  version?: LibraryVersion
  asset: AssetDetail | null
}

export interface UnusedCount {
  version?: LibraryVersion
  count: number
  unanswered: UnansweredUses[]
}

export interface DeletePlan {
  free: string[]
  renders: string[]
  used: AssetUsesResponse
  offline?: string[]
  tracked?: string[]
  locked: { id: string; name: string; usedBy: AssetUse[] }[]
  names: Record<string, string>
}

export interface AssetsDeleteResponse {
  deleted: string[]
  kept: { id: string; name: string; error: string }[]
}

export type AssetDeleteResponse = { ok: true } | { ok: false; error: string; usedBy: AssetUse[] }

export type UploadPatchResponse = ContractUploadPatchResponse<AssetItem>

export type ImportState = 'scanning' | 'importing' | 'waiting' | 'done' | 'failed' | 'cancelled'

export interface ImportJob {
  operation?: 'link' | 'archive' | 'scan'
  archive?: { source: string; saved: number; matched: string[] }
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

export type BrowseResponse =
  | { ok: true; dir: string; files: ScanFile[]; skipped: ImportSkip[]; more: boolean }
  | { ok: false; error: string }

export interface AssetsSettings {
  previewWidth: number
  previewBitrate: number
}

export type ServerEvent =
  | UploadEvent
  | { type: 'library'; revision: number; run?: string; derived?: number; probe?: AssetProbe }
  | { type: 'derived'; id: string; derived: DerivedStatus; seq?: number }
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

export const PLUGIN_API_VERSION = 4

export interface RemoteAssetProject {
  id: string
  name: string
  used: boolean
  folder: string | null
  key?: string
}

export interface RemoteAssetItem {
  localId?: string
  membership?: RemoteAssetProject[]
  missing?: boolean
  previewCached?: boolean
  thumbCached?: boolean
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
  incomplete?: boolean
  offlineSupported?: boolean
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
