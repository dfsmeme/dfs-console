import { z } from 'zod'
import { type CreateUploadBatchResponse, UPLOAD_SAMPLE_BYTES } from './assets.ts'
import { parseRemoteRef } from './remote-read.ts'

export const UPLOAD_MIN_CHUNK = 1024 * 1024
export const UPLOAD_MAX_CHUNK = 32 * 1024 * 1024
export const UPLOAD_FIRST_CHUNK = 4 * 1024 * 1024
export const UPLOAD_TARGET_SECONDS = 8
const CHUNK_STEP = 256 * 1024
export const UPLOAD_MAX_BACKOFF_MS = 30_000
export const UPLOAD_MOVING_RETRY_MS = 3000
export const UPLOAD_LEASE_MS = 60_000
export const UPLOAD_BATCH_LIMIT = 500
export const UPLOAD_DONE_KEEP_MS = 24 * 60 * 60 * 1000
export const UPLOAD_SPEED_WINDOW_MS = 20_000

export function nextChunkSize(bytes: number, ms: number) {
  if (ms <= 0 || bytes <= 0) return UPLOAD_FIRST_CHUNK
  const ideal = (bytes / ms) * 1000 * UPLOAD_TARGET_SECONDS
  const rounded = Math.round(ideal / CHUNK_STEP) * CHUNK_STEP
  return Math.max(UPLOAD_MIN_CHUNK, Math.min(UPLOAD_MAX_CHUNK, rounded))
}

export function backoffMs(attempt: number) {
  return Math.min(UPLOAD_MAX_BACKOFF_MS, 1000 * 2 ** Math.max(0, attempt - 1))
}

export const DELEGATED_THREAD_PREFIX = 'thr_delegated_'

const ProjectRef = z.string().min(1).max(200).nullable()

const SelectionIds = z
  .array(z.string().regex(/^[0-9a-f]{32}$/))
  .min(1)
  .max(UPLOAD_BATCH_LIMIT)
  .refine((ids) => new Set(ids).size === ids.length)
const ThreadTarget = z.object({
  kind: z.literal('thread'),
  grantGeneration: z.number().int().positive().optional(),
  projectId: ProjectRef,
  threadKey: z.string().min(1).max(200),
  selectionIds: SelectionIds.optional(),
  title: z.string().max(200).nullable(),
})

export const UploadTarget = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('library'), projectId: ProjectRef, availableOnly: z.boolean().optional() }),
  z.object({ kind: z.literal('pick'), projectId: ProjectRef, requestId: z.string().min(1).max(100) }),
  ThreadTarget,
])

export type UploadTarget = z.infer<typeof UploadTarget>

const BatchTarget = z.discriminatedUnion('kind', [
  ...UploadTarget.options,
  ThreadTarget.extend({ kind: z.literal('thread-selection'), selectionIds: SelectionIds }).refine(
    (target) => !target.threadKey.startsWith(DELEGATED_THREAD_PREFIX),
  ),
])

export type UploadBatchTarget = z.infer<typeof BatchTarget>

export function uploadBatchTarget(target: UploadTarget): UploadBatchTarget {
  if (target.kind !== 'thread' || !target.selectionIds) return target
  return { ...target, kind: 'thread-selection', selectionIds: target.selectionIds }
}

export function parseUploadBatchTarget(value: unknown, count: number): UploadBatchTarget | 'old-page' | null {
  const result = BatchTarget.safeParse(value)
  if (!result.success) return null
  const target = result.data
  if (target.kind === 'thread') {
    if (!target.threadKey.startsWith(DELEGATED_THREAD_PREFIX)) return 'old-page'
    if (target.selectionIds) return null
  }
  if (target.kind === 'thread-selection' && target.selectionIds.length !== count) return null
  return target
}

export function matchesUploadSelection(
  target: Extract<UploadBatchTarget, { kind: 'thread-selection' }>,
  created: Extract<CreateUploadBatchResponse, { ok: true }>,
) {
  const { batch, items } = created
  if (!batch?.id || !Array.isArray(items) || items.some((item) => !item?.id)) return false
  const saved = parseUploadBatchTarget(batch.target, items.length)
  return (
    saved !== null &&
    saved !== 'old-page' &&
    saved.kind === 'thread-selection' &&
    (target.projectId === saved.projectId ||
      (target.projectId !== null && parseRemoteRef(target.projectId)?.id === saved.projectId)) &&
    saved.threadKey === target.threadKey &&
    saved.grantGeneration === target.grantGeneration &&
    items.length === target.selectionIds.length &&
    new Set(items.map((item) => item.id)).size === items.length &&
    items.every(
      (item, index) =>
        item.batchId === batch.id && item.ordinal === index && saved.selectionIds[index] === target.selectionIds[index],
    )
  )
}

export const UploadBackend = z.enum(['browser', 'desktop'])

export type UploadBackend = z.infer<typeof UploadBackend>

export function parseUploadTarget(value: unknown): UploadTarget | null {
  const parsed = BatchTarget.safeParse(value)
  if (!parsed.success) return null
  const target = parsed.data
  return target.kind === 'thread-selection' ? { ...target, kind: 'thread' } : target
}

export function uploadPriority(target: UploadBatchTarget | null) {
  return target && target.kind !== 'library' ? 0 : 1
}

export const VIEW_UPLOAD = 'ui/upload'
export const VIEW_OPEN_UPLOADS = 'ui/open-uploads'
export const UPLOAD_RESULT = 'ui/upload-result'

export interface ViewUploadRequest {
  method: typeof VIEW_UPLOAD
  id: string
  params: { files: File[]; folderPaths: (string | null)[]; target: UploadTarget; roots: UploadRoot[] }
}

export interface ViewOpenUploadsRequest {
  method: typeof VIEW_OPEN_UPLOADS
}

export type UploadReply = { ok: true; batchId: string; itemIds: (string | null)[] } | { ok: false; error: string }

export interface UploadResultMessage {
  method: typeof UPLOAD_RESULT
  id: string
  result: UploadReply
}

export interface UploadRoot {
  readonly kind: 'file' | 'directory'
  readonly name: string
}

function handlesOf(value: unknown): UploadRoot[] {
  const Handle = (globalThis as { FileSystemHandle?: abstract new () => unknown }).FileSystemHandle
  if (!Array.isArray(value) || !Handle) return []
  return value.filter((handle): handle is UploadRoot => handle instanceof Handle)
}

function isFileList(value: unknown): value is File[] {
  return Array.isArray(value) && value.length > 0 && value.every((file) => file instanceof Blob && 'name' in file)
}

export function parseViewUpload(data: unknown): ViewUploadRequest | null {
  const value = data as { method?: unknown; id?: unknown; params?: Record<string, unknown> } | null
  if (value?.method !== VIEW_UPLOAD || typeof value.id !== 'string' || !value.params) return null
  const { files, folderPaths, target, roots } = value.params
  if (!isFileList(files) || !Array.isArray(folderPaths) || folderPaths.length !== files.length) return null
  if (!folderPaths.every((path) => path === null || typeof path === 'string')) return null
  const parsed = parseUploadTarget(target)
  if (!parsed) return null
  return {
    method: VIEW_UPLOAD,
    id: value.id,
    params: { files, folderPaths: folderPaths as (string | null)[], target: parsed, roots: handlesOf(roots) },
  }
}

export function isOpenUploads(data: unknown) {
  return (data as { method?: unknown } | null)?.method === VIEW_OPEN_UPLOADS
}

export function parseUploadResult(data: unknown): UploadResultMessage | null {
  const value = data as { method?: unknown; id?: unknown; result?: { ok?: unknown } } | null
  if (value?.method !== UPLOAD_RESULT || typeof value.id !== 'string' || typeof value.result?.ok !== 'boolean') {
    return null
  }
  return value as UploadResultMessage
}

async function base64Of(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let text = ''
  for (let index = 0; index < bytes.length; index += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  }
  return btoa(text)
}

export async function uploadSample(file: Blob) {
  const length = Math.min(file.size, UPLOAD_SAMPLE_BYTES)
  const [head, tail] = await Promise.all([
    base64Of(file.slice(0, length)),
    base64Of(file.slice(file.size - length, file.size)),
  ])
  return { head, tail }
}

export function uploadMatchKey(item: {
  name: string
  size: number
  lastModified: number | null
  folderPath: string | null
}) {
  return [item.folderPath ?? item.name, item.size, item.lastModified ?? ''].join('\0')
}

export const DESKTOP_UPLOADS_KEY = 'dfsUploads'

export const DESKTOP_UPLOAD_CHANNELS = {
  add: 'dfs-uploads:add',
  spoolOpen: 'dfs-uploads:spool-open',
  spoolWrite: 'dfs-uploads:spool-write',
  spoolClose: 'dfs-uploads:spool-close',
  action: 'dfs-uploads:action',
  clearFinished: 'dfs-uploads:clear-finished',
  state: 'dfs-uploads:state',
  changed: 'dfs-uploads:changed',
  openPanel: 'dfs-uploads:open-panel',
  reselect: 'dfs-uploads:reselect',
} as const

export type DesktopUploadPhase = 'pending' | 'reading' | 'sending' | 'retrying' | 'waiting' | 'failed'

export type DesktopUploadFix = 'restart' | 'remove' | 'reselect'

export type DesktopUploadProblem = 'missing' | 'changed' | 'busy' | 'offline' | 'moving' | 'leased'

export interface DesktopUploadItem {
  id: string
  batchId: string
  name: string
  size: number
  offset: number
  sent: number
  speed: number | null
  phase: DesktopUploadPhase
  problem: DesktopUploadProblem | null
  error: string | null
  fixes: DesktopUploadFix[]
}

export interface DesktopUploadState {
  canUploadSelections?: boolean
  canCancelBatchItem?: boolean
  items: DesktopUploadItem[]
}

export type DesktopUploadCancelResult = 'cancelled' | 'not-in-batch' | 'local-only' | 'failed' | 'unsupported'

export type DesktopUploadAction = 'pause' | 'resume' | 'cancel' | 'retry' | 'restart'

export type UploadCancelRef = { batch: string } | { batchId: string; itemId: string }

export type DesktopUploadRef = UploadCancelRef | { item: string }

export type DesktopUploadReply =
  | { ok: true; batchId: string; itemIds: (string | null)[]; pageIndexes: number[] }
  | { ok: false; error: string }

export interface DfsUploadsApi {
  add(files: File[], folderPaths: (string | null)[], target: UploadBatchTarget): Promise<DesktopUploadReply>
  act(action: DesktopUploadAction, ref: DesktopUploadRef): Promise<DesktopUploadCancelResult | undefined>
  clearFinished(): Promise<void>
  state(): Promise<DesktopUploadState>
  onState(listener: (state: DesktopUploadState) => void): () => void
  onOpenPanel(listener: () => void): () => void
  reselect(itemId: string): Promise<'matched' | 'mismatch' | null>
}

export function desktopUploads(): DfsUploadsApi | null {
  const api = (globalThis as Record<string, unknown>)[DESKTOP_UPLOADS_KEY]
  return api && typeof api === 'object' ? (api as DfsUploadsApi) : null
}

export function uploadChannels(local: boolean) {
  const channels: Record<keyof typeof DESKTOP_UPLOAD_CHANNELS, string> = { ...DESKTOP_UPLOAD_CHANNELS }
  if (local) {
    for (const key of Object.keys(channels) as (keyof typeof channels)[]) channels[key] = `local:${channels[key]}`
  }
  return channels
}
