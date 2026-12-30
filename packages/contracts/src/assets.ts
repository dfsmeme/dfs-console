import { z } from 'zod'
import { ENGINES } from './engines.ts'
import type { Language } from './i18n.ts'
import { ASSET_ID_PATTERN, AssetId, ProjectId } from './ids.ts'
import { RENDER_NOTE_LIMIT } from './render.ts'

export const ASSET_MANIFEST_FILE = '.dfs/assets.json'
export const ASSET_PATH_EXCLUDED = ['.dfs', '.git'] as const

function isPlainPath(value: string) {
  if (!value || value.startsWith('/') || value.includes('\\') || /^[a-z][a-z0-9+.-]*:/i.test(value)) return false
  return value.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..')
}

export function isAssetPath(value: string) {
  if (!isPlainPath(value) || /\p{Cc}/u.test(value)) return false
  const first = value.split('/')[0] ?? ''
  return !ASSET_PATH_EXCLUDED.some((dir) => dir === first)
}

export const ASSETS_PLUGIN_ID = 'assets'
export const ASSET_ITEM_KEY = 'asset'
export const ASSET_FILE_TOOL = 'get_asset_file'
export const ASSET_THREAD_FILES_DIR = 'threads'
const THREAD_DIR_ID = /^thr_[A-Za-z0-9-]{1,80}$/

export function assetThreadFilesDir(assetsCacheDir: string, threadId: string, join: (...parts: string[]) => string) {
  return THREAD_DIR_ID.test(threadId) ? join(assetsCacheDir, ASSET_THREAD_FILES_DIR, threadId) : null
}

export function assetSource(id: string) {
  return { window: ASSETS_PLUGIN_ID, params: { [ASSET_ITEM_KEY]: id } }
}

export function assetIdsIn(text: string) {
  return [...new Set(text.match(new RegExp(`(?<!~)${ASSET_ID_PATTERN}`, 'g')) ?? [])]
}

export const EDITOR_PLUGIN_ID = 'editor'

export const ASSET_KINDS = ['screen', 'audio', 'footage', 'image', 'render', 'other'] as const

export const AssetKind = z.enum(ASSET_KINDS)

export type AssetKind = z.infer<typeof AssetKind>

export const ASSET_NAME_LIMIT = 200

export const AssetSummary = z.object({
  id: AssetId,
  name: z.string().min(1).max(ASSET_NAME_LIMIT),
  kind: AssetKind,
  mimeType: z.string(),
  size: z.number().int().nonnegative(),
  duration: z.number().nonnegative().nullable(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  projectId: ProjectId.nullable(),
  uploadedAt: z.number().int(),
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  ext: z.string(),
})

export type AssetSummary = z.infer<typeof AssetSummary>

export const AssetBrief = AssetSummary.extend({
  projectName: z.string().nullable(),
  originalPlayable: z.boolean(),
})

export type AssetBrief = z.infer<typeof AssetBrief>

export const AssetRef = z.object({ assetId: AssetId, path: z.string().refine(isAssetPath) })

export type AssetRef = z.infer<typeof AssetRef>

export const ASSET_REFS_LIMIT = 5000

export const AssetRefsRequest = z.object({ refs: z.array(AssetRef).max(ASSET_REFS_LIMIT) })

export type AssetRefsRequest = z.infer<typeof AssetRefsRequest>

export const AssetRefsResponse = z.object({
  ok: z.literal(true),
  assets: z.record(z.string(), AssetBrief.nullable()),
})

export type AssetRefsResponse = z.infer<typeof AssetRefsResponse>

export const AssetContent = z.object({
  independent: z.boolean().optional(),
  asset: AssetBrief.nullable(),
  localPath: z.string().nullable(),
  previewPath: z.string().optional(),
})

export type AssetContent = z.infer<typeof AssetContent>

export const ASSET_BRIEFS_LIMIT = 500

export const AssetBriefsRequest = z.object({ ids: z.array(z.string()).max(ASSET_BRIEFS_LIMIT) })

export type AssetBriefsRequest = z.infer<typeof AssetBriefsRequest>

export const AssetBriefsResponse = z.object({ assets: z.record(z.string(), AssetBrief.nullable()) })

export type AssetBriefsResponse = z.infer<typeof AssetBriefsResponse>

export const REFERENCES_DIR = 'references'

export function isReferencePath(value: string) {
  return isAssetPath(value) && value.startsWith(`${REFERENCES_DIR}/`)
}

export const ASSET_CONFLICTS = ['replace', 'rename'] as const

export const AssetConflict = z.enum(ASSET_CONFLICTS)

export type AssetConflict = z.infer<typeof AssetConflict>

export const PULL_METHODS = ['reflink', 'link', 'copy', 'download'] as const

export const PullMethod = z.enum(PULL_METHODS)

export type PullMethod = z.infer<typeof PullMethod>

export const ASSET_ADOPTIONS = ['reference', 'engine'] as const

export const AssetAdoption = z.enum(ASSET_ADOPTIONS)

export type AssetAdoption = z.infer<typeof AssetAdoption>

export const AddProjectAssetRequest = z.object({
  assetId: AssetId,
  path: z.string().refine(isAssetPath).optional(),
  conflict: AssetConflict.optional(),
  adopt: AssetAdoption.optional(),
})

export type AddProjectAssetRequest = z.infer<typeof AddProjectAssetRequest>

export const RemoteAssetAdoption = z
  .object({
    assetId: AssetId,
    adopt: z.literal('reference'),
    remaining: z.array(AssetId).default([]),
  })
  .strict()

export const PathTaken = z.object({ path: z.string(), renamed: z.string() })

export type PathTaken = z.infer<typeof PathTaken>

export const AddProjectAssetResponse = z.union([
  z.object({
    ok: z.literal(true),
    path: z.string(),
    added: z.boolean(),
    pulled: z.boolean(),
    method: PullMethod.nullable().optional(),
    also: z.array(z.string()).optional(),
  }),
  z.object({ ok: z.literal(false), error: z.string(), taken: PathTaken.optional() }),
])

export type AddProjectAssetResponse = z.infer<typeof AddProjectAssetResponse>

export const RemoveProjectAssetRequest = z.object({ assetId: AssetId, path: z.string().refine(isReferencePath) })

export type RemoveProjectAssetRequest = z.infer<typeof RemoveProjectAssetRequest>

export const REMOVED_FILES = ['deleted', 'kept', 'missing'] as const

export const RemoveProjectAssetResponse = z.union([
  z.object({ ok: z.literal(true), path: z.string(), file: z.enum(REMOVED_FILES) }),
  z.object({ ok: z.literal(false), error: z.string() }),
])

export type RemoveProjectAssetResponse = z.infer<typeof RemoveProjectAssetResponse>

export const AssetPlace = z.object({ engine: z.enum(ENGINES), dir: z.string(), folder: z.string() })

export type AssetPlace = z.infer<typeof AssetPlace>

export const AssetPlacesResponse = z.object({
  places: z.array(AssetPlace),
  current: z.string().nullable(),
  taken: z.array(z.string()),
  device: z.number().nullable().optional(),
})

export type AssetPlacesResponse = z.infer<typeof AssetPlacesResponse>

export const PROJECT_ASSETS_API = {
  add: 'api/project-assets',
  places: 'api/project-assets/places',
  remove: 'api/project-assets/remove',
} as const

const UNSAFE_NAME = /[\\/:*?"<>|\p{Cc}\s]+/gu

export function assetFileName(name: string, ext: string) {
  const cleaned = name
    .replace(UNSAFE_NAME, '_')
    .replace(/^[._]+/, '')
    .replace(/_+$/, '')
  const base = cleaned || 'asset'
  const lowerExt = ext.toLowerCase()
  return lowerExt && !base.toLowerCase().endsWith(lowerExt) ? `${base}${lowerExt}` : base
}

export function defaultAssetPath(
  asset: { name: string; ext: string },
  folder: string,
  taken: ReadonlySet<string> = new Set(),
) {
  const file = assetFileName(asset.name, asset.ext)
  const dot = file.lastIndexOf('.')
  const stem = dot > 0 ? file.slice(0, dot) : file
  const suffix = dot > 0 ? file.slice(dot) : ''
  const dir = folder ? `${folder.replace(/\/+$/, '')}/` : ''
  let candidate = `${dir}${file}`
  for (let n = 2; taken.has(candidate); n++) candidate = `${dir}${stem}-${n}${suffix}`
  return candidate
}

const UNSAFE_REFERENCE_NAME = /[\\/\p{Cc}]+/gu

export function referenceAssetPath(asset: { name: string; ext: string; folderPath?: string | null }) {
  const folderPath = asset.folderPath ?? null
  if (folderPath && isAssetPath(folderPath)) return `${REFERENCES_DIR}/${folderPath}`
  const cleaned = asset.name.replace(UNSAFE_REFERENCE_NAME, '_').trim().replace(/^\.+/, '')
  const base = cleaned || 'asset'
  const lowerExt = asset.ext.toLowerCase()
  const file = lowerExt && !base.toLowerCase().endsWith(lowerExt) ? `${base}${lowerExt}` : base
  return `${REFERENCES_DIR}/${file}`
}

export function renamedAssetPath(path: string, n: number) {
  const slash = path.lastIndexOf('/')
  const dir = path.slice(0, slash + 1)
  const file = path.slice(slash + 1)
  const dot = file.lastIndexOf('.')
  const stem = dot > 0 ? file.slice(0, dot) : file
  const suffix = dot > 0 ? file.slice(dot) : ''
  return `${dir}${stem} (${n})${suffix}`
}

function assetPath(id: string) {
  return `api/assets/${encodeURIComponent(id)}`
}

export const ASSET_SIZE_QUERY = 'size'
export const ASSET_SMALL_SIZE = 's'
export const ASSET_SMALL_SIDE = 128

export function isSmallAssetSize(value: string | null | undefined) {
  return value === ASSET_SMALL_SIZE
}

export const AssetWords = z.array(z.object({ text: z.string(), start: z.number().nonnegative() }))
export type AssetWords = z.infer<typeof AssetWords>

export type ProjectAssetChoice =
  | { source: string; folder: string; count: number; root: string; follow: boolean }
  | { id: string; name: string; folderPath: string | null }

export interface ProjectAssetOptions {
  choices: ProjectAssetChoice[]
  more: boolean
}

export const ASSET_API = {
  projectOptions: 'api/project-options',
  associate: 'api/assets/associate',
  sources: 'api/sources',
  words: (id: string) => `${assetPath(id)}/words`,
  health: 'api/health',
  briefs: 'api/assets/briefs',
  refs: 'api/refs',
  protectedFile: 'api/project-file-protection',
  asset: assetPath,
  contentByHash: (hash: string) => `api/assets/by-hash/${encodeURIComponent(hash)}/content`,
  content: (id: string, preserve = false) => `${assetPath(id)}/content${preserve ? '?preserve=1' : ''}`,
  file: (id: string) => `${assetPath(id)}/file`,
  preview: (id: string) => `${assetPath(id)}/preview`,
  thumbnail: (id: string, small = false) =>
    `${assetPath(id)}/thumbnail${small ? `?${ASSET_SIZE_QUERY}=${ASSET_SMALL_SIZE}` : ''}`,
  frame: (id: string) => `${assetPath(id)}/frame`,
  waveform: (id: string) => `${assetPath(id)}/waveform`,
  renders: 'api/renders',
  made: 'api/made',
  upload: (id: string) => `api/uploads/${encodeURIComponent(id)}`,
  uploadAction: (id: string, action: 'pause' | 'resume' | 'retry' | 'restart' | 'precheck') =>
    `api/uploads/${encodeURIComponent(id)}/${action}`,
  uploadBatchItem: (batchId: string, itemId: string) =>
    `api/upload-batches/${encodeURIComponent(batchId)}/items/${encodeURIComponent(itemId)}`,
  uploadBatches: 'api/upload-batches',
  uploadBatchesClear: 'api/upload-batches/clear',
  uploadBatch: (id: string, action: 'items' | 'pause' | 'resume' | 'cancel' | 'retry' | 'claim') =>
    `api/upload-batches/${encodeURIComponent(id)}/${action}`,
  card: (id: string, project: string | null, language: Language) =>
    `${assetPath(id)}/card?${new URLSearchParams({ ...(project ? { project } : {}), lang: language })}`,
} as const

export const AssetCard = z.object({
  title: z.string().min(1),
  text: z.string().min(1),
  handoff: z.string().min(1),
})

export type AssetCard = z.infer<typeof AssetCard>

export const AssetCardResponse = z.object({ card: AssetCard.nullable(), paths: z.array(z.string()).optional() })

export type AssetCardResponse = z.infer<typeof AssetCardResponse>

export type UploadState = 'queued' | 'uploading' | 'paused' | 'finishing' | 'done' | 'failed'

export interface UploadSession {
  id: string
  batchId: string | null
  ordinal: number
  name: string
  size: number
  lastModified: number | null
  offset: number
  state: UploadState
  projectId: string | null
  folderPath: string | null
  assetId: string | null
  duplicate: boolean
  expired: boolean
  error: string | null
  sender: string | null
  createdAt: number
  updatedAt: number
}

export interface UploadItemInput {
  name: string
  size: number
  type?: string
  lastModified?: number
  folderPath?: string | null
  head?: string
  tail?: string
  origin?: UploadOrigin | null
}

export interface UploadOrigin {
  machine: string
  name: string
  assetId: string
}

export const PEER_DEVICE_PREFIX = 'peer:'

export function peerDevice(peerId: string, device: string) {
  return `${PEER_DEVICE_PREFIX}${peerId}:${device}`
}

export const PEER_PROJECT_MARK = '~'

export function peerMachineOf(scope: string) {
  return scope.slice(PEER_DEVICE_PREFIX.length, -1).split(PEER_PROJECT_MARK)[0] ?? ''
}

export function peerScopeOf(device: string | null | undefined) {
  if (!device?.startsWith(PEER_DEVICE_PREFIX)) return null
  const end = device.indexOf(':', PEER_DEVICE_PREFIX.length)
  return end > PEER_DEVICE_PREFIX.length ? device.slice(0, end + 1) : null
}

export interface CreateUploadBatchBody {
  target: unknown
  projectId: string | null
  folder: string | null
  backend: 'browser' | 'desktop'
  items: UploadItemInput[]
}

export type UploadBatchState = 'active' | 'paused' | 'done'

export interface UploadBatchCounts {
  total: number
  done: number
  duplicate: number
  failed: number
  queued: number
  paused: number
  expired: number
}

export interface UploadBatchSummary {
  id: string
  deviceId: string
  backend: 'browser' | 'desktop'
  target: unknown
  projectId: string | null
  folder: string | null
  state: UploadBatchState
  counts: UploadBatchCounts
  bytes: { total: number; received: number }
  speed: number
  leased: boolean
  createdAt: number
  updatedAt: number
}

export type CreateUploadBatchResponse =
  | { ok: true; batch: UploadBatchSummary; items: UploadSession[] }
  | { ok: false; error: string }

export interface UploadBatchesResponse {
  device: string
  batches: UploadBatchSummary[]
}

export interface UploadBatchItemsResponse {
  items: UploadSession[]
  next: number | null
}

export interface UploadClaimResponse {
  matches: (UploadSession | null)[]
}

export type UploadFailure = 'offset' | 'moving' | 'gone' | 'paused' | 'leased' | 'failed'

export type UploadPatchResponse<Asset = AssetSummary> =
  | { ok: true; session: UploadSession; asset: Asset | null }
  | { ok: false; reason: UploadFailure; error: string; session: UploadSession | null }

export type UploadEvent =
  | { type: 'uploads-changed'; batchId: string; batch: UploadBatchSummary | null }
  | { type: 'upload-item'; item: UploadSession }

export const UPLOAD_GRANT_HEADER = 'x-dfs-upload-grant'
export const UPLOAD_OFFSET_HEADER = 'upload-offset'
export const UPLOAD_SENDER_HEADER = 'x-dfs-upload-sender'
export const UPLOAD_CHUNK_LIMIT = 64 * 1024 * 1024
export const UPLOAD_SIZE_LIMIT = 256 * 1024 ** 3
export const UPLOAD_SAMPLE_BYTES = 16 * 1024

export const RenderOrigin = z.object({
  projectId: ProjectId,
  round: z.number().int().positive(),
  composition: z.string().min(1).max(200),
  note: z.string().max(RENDER_NOTE_LIMIT),
  renderedAt: z.number().int(),
})

export type RenderOrigin = z.infer<typeof RenderOrigin>

export const StoreRenderRequest = RenderOrigin.omit({ projectId: true }).extend({
  fileVersion: z.string().max(128).optional(),
  file: z.string().min(1).max(4096),
  name: z.string().min(1).max(ASSET_NAME_LIMIT),
})

export type StoreRenderRequest = z.infer<typeof StoreRenderRequest>

export const STORE_RENDER_FAILURES = ['moving', 'missing', 'full', 'failed'] as const

export const StoreRenderResponse = z.union([
  z.object({ ok: z.literal(true), asset: AssetBrief, duplicate: z.boolean() }),
  z.object({ ok: z.literal(false), reason: z.enum(STORE_RENDER_FAILURES), error: z.string() }),
])

export type StoreRenderResponse = z.infer<typeof StoreRenderResponse>

export const MADE_KINDS = ['aroll', 'broll'] as const

export const MADE_INPUT_ROLES = ['photo', 'audio', 'image'] as const

export const MadeOrigin = z.object({
  platform: z.string().min(1).max(64),
  model: z.string().min(1).max(200),
  kind: z.enum(MADE_KINDS),
  prompt: z.string().max(4000),
  seconds: z.number().positive().nullable(),
  inputs: z.array(z.object({ role: z.enum(MADE_INPUT_ROLES), assetId: AssetId, hash: z.string() })).max(3),
  madeAt: z.number(),
})

export type MadeOrigin = z.infer<typeof MadeOrigin>

export const StoreMadeRequest = z.object({
  file: z.string().min(1).max(4096),
  name: z.string().min(1).max(ASSET_NAME_LIMIT),
  made: MadeOrigin,
})

export type StoreMadeRequest = z.infer<typeof StoreMadeRequest>
