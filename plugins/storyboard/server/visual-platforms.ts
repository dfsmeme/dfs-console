import type { VideoPlatform } from '@dfs/contracts'
import type { VisualKind, VisualRole } from '../shared/visuals.ts'

const MB = 1024 * 1024
const CALL_MS = 60_000
const SEND_MS = 5 * 60_000
const DETAIL_LIMIT = 300
const RESULT_KEPT_SECONDS = 24 * 60 * 60

export const ASPECTS = ['16:9', '9:16', '1:1'] as const

export type Aspect = (typeof ASPECTS)[number]

export interface VisualBytes {
  role: VisualRole
  name: string
  mimeType: string
  bytes: Buffer
}

export interface VisualOrder {
  id: string
  kind: VisualKind
  model: string
  prompt: string
  seconds: number | null
  aspect: Aspect
  files: VisualBytes[]
  uploads: string[]
}

export interface PlatformAccess {
  key: string
  testUrl: string | null
  fetch: typeof fetch
}

export interface PlatformJob {
  id: string
  statusUrl: string
  resultUrl: string
  cancelUrl: string | null
}

export type PlatformSeen =
  | { state: 'queued'; ahead: number | null }
  | { state: 'making' }
  | { state: 'done'; url: string }
  | { state: 'failed'; detail: string }
  | { state: 'cancelled' }

export type PlatformErrorKind = 'refused' | 'key' | 'gone' | 'busy' | 'unsure'

export class PlatformError extends Error {
  readonly kind: PlatformErrorKind

  constructor(kind: PlatformErrorKind, detail: string) {
    super(detail)
    this.kind = kind
  }
}

export interface VisualAdapter {
  seconds: { min: number; max: number }
  prompt: Record<VisualKind, number>
  bytes: Record<VisualRole, number>
  minImageSide: number
  model(kind: VisualKind, withImage: boolean): string
  upload?(access: PlatformAccess, file: VisualBytes): Promise<string>
  submit(access: PlatformAccess, order: VisualOrder): Promise<PlatformJob>
  look(access: PlatformAccess, job: PlatformJob): Promise<PlatformSeen>
  cancel?(access: PlatformAccess, job: PlatformJob): Promise<'cancelled' | 'asked' | 'finished'>
  discard?(access: PlatformAccess, upload: string): Promise<void>
}

type Json = Record<string, unknown>

function objectOf(value: unknown): Json {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {}
}

function errorKind(status: number): PlatformErrorKind {
  if (status === 401 || status === 403) return 'key'
  if (status === 404) return 'gone'
  if (status === 429) return 'busy'
  return status >= 500 || status === 408 || status === 409 ? 'unsure' : 'refused'
}

function cleanDetail(text: string, key: string) {
  return text
    .replaceAll(key, '***')
    .replace(/data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]*/gi, 'data:…')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, DETAIL_LIMIT)
}

interface Call extends RequestInit {
  detail: (body: Json) => string | null
  timeout?: number
}

async function call(access: PlatformAccess, url: string, { detail, timeout = CALL_MS, ...init }: Call) {
  let status: number
  let text: string
  try {
    const res = await access.fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(timeout) })
    status = res.status
    text = await res.text()
  } catch (error) {
    throw new PlatformError('unsure', cleanDetail((error as Error).message, access.key))
  }
  let body: Json = {}
  try {
    body = objectOf(JSON.parse(text))
  } catch {}
  return {
    status,
    body,
    detail: cleanDetail(`${detail(body) ?? ''} (HTTP ${status})`, access.key),
  }
}

async function callOk(access: PlatformAccess, url: string, init: Call) {
  const answer = await call(access, url, init)
  if (answer.status >= 200 && answer.status < 300) return answer.body
  throw new PlatformError(errorKind(answer.status), answer.detail)
}

function textOf(value: unknown) {
  return typeof value === 'string' && value ? value : null
}

const FAL_ORIGIN = 'https://queue.fal.run'
const FAL_AVATAR = 'fal-ai/kling-video/ai-avatar/v2/standard'
const FAL_TEXT = 'fal-ai/kling-video/v3/standard/text-to-video'
const FAL_IMAGE = 'fal-ai/kling-video/v3/standard/image-to-video'

function falDetail(body: Json) {
  if (Array.isArray(body.detail))
    return body.detail
      .map((item) => textOf(objectOf(item).msg))
      .filter(Boolean)
      .join('; ')
  return textOf(body.detail) ?? textOf(body.error)
}

function falHeaders(access: PlatformAccess) {
  return { authorization: `Key ${access.key}` }
}

function dataUri(files: VisualBytes[], role: VisualRole) {
  const file = files.find((item) => item.role === role)
  return file ? `data:${file.mimeType};base64,${file.bytes.toString('base64')}` : undefined
}

function falInput({ kind, prompt, seconds, aspect, files }: VisualOrder) {
  if (kind === 'aroll')
    return {
      image_url: dataUri(files, 'photo'),
      audio_url: dataUri(files, 'audio'),
      ...(prompt ? { prompt } : {}),
    }
  const image = dataUri(files, 'image')
  return {
    prompt,
    duration: String(seconds),
    generate_audio: false,
    ...(image ? { start_image_url: image } : { aspect_ratio: aspect }),
  }
}

const fal: VisualAdapter = {
  seconds: { min: 3, max: 15 },
  prompt: { aroll: 2500, broll: 2500 },
  bytes: { photo: 10 * MB, image: 10 * MB, audio: 10 * MB },
  minImageSide: 300,
  model: (kind, withImage) => (kind === 'aroll' ? FAL_AVATAR : withImage ? FAL_IMAGE : FAL_TEXT),
  async submit(access, order) {
    const origin = access.testUrl ?? FAL_ORIGIN
    const body = await callOk(access, `${origin}/${order.model}`, {
      method: 'POST',
      headers: {
        ...falHeaders(access),
        'content-type': 'application/json',
        'x-fal-store-io': '0',
        'x-fal-object-lifecycle-preference': JSON.stringify({ expiration_duration_seconds: RESULT_KEPT_SECONDS }),
      },
      body: JSON.stringify(falInput(order)),
      detail: falDetail,
      timeout: SEND_MS,
    })
    const [id, statusUrl, resultUrl, cancelUrl] = [
      body.request_id,
      body.status_url,
      body.response_url,
      body.cancel_url,
    ].map(textOf)
    const ours = (url: string | null | undefined) => (url ? URL.parse(url)?.origin === origin : false)
    if (!id || !statusUrl || !resultUrl || !ours(statusUrl) || !ours(resultUrl) || (cancelUrl && !ours(cancelUrl)))
      throw new PlatformError('unsure', 'fal: unexpected response')
    return { id, statusUrl, resultUrl, cancelUrl: cancelUrl ?? null }
  },
  async look(access, job) {
    const seen = await callOk(access, job.statusUrl, { headers: falHeaders(access), detail: falDetail })
    if (seen.status === 'IN_QUEUE')
      return { state: 'queued', ahead: typeof seen.queue_position === 'number' ? seen.queue_position : null }
    if (seen.status !== 'COMPLETED') return { state: 'making' }
    if (seen.error || seen.error_type) {
      if (seen.error_type === 'client_cancelled') return { state: 'cancelled' }
      const detail = [textOf(seen.error_type), textOf(seen.error)].filter(Boolean).join(': ')
      return { state: 'failed', detail: cleanDetail(detail, access.key) }
    }
    const result = await call(access, job.resultUrl, { headers: falHeaders(access), detail: falDetail })
    if (result.status >= 200 && result.status < 300) {
      const url = textOf(objectOf(result.body.video).url)
      return url ? { state: 'done', url } : { state: 'failed', detail: result.detail }
    }
    const kind = errorKind(result.status)
    if (kind === 'refused') return { state: 'failed', detail: result.detail }
    throw new PlatformError(kind, result.detail)
  },
  async cancel(access, job) {
    if (!job.cancelUrl) return 'asked'
    const answer = await call(access, job.cancelUrl, {
      method: 'PUT',
      headers: falHeaders(access),
      detail: falDetail,
    })
    if (answer.status === 200) return 'cancelled'
    if (answer.status === 202) return 'asked'
    if (answer.status === 400) return 'finished'
    throw new PlatformError(errorKind(answer.status), answer.detail)
  },
}

const HEYGEN_ORIGIN = 'https://api.heygen.com'
const HEYGEN_AVATAR = 'heygen-avatar-6'
const HEYGEN_VIDEO = 'heygen-video-1'

function heygenDetail(body: Json) {
  const error = objectOf(body.error)
  return [textOf(error.code), textOf(error.message)].filter(Boolean).join(': ') || null
}

function heygenHeaders(access: PlatformAccess) {
  return { 'x-api-key': access.key }
}

function heygenUrl(access: PlatformAccess, path: string) {
  return `${access.testUrl ?? HEYGEN_ORIGIN}${path}`
}

function heygenInput({ kind, prompt, seconds, aspect, files, uploads, model }: VisualOrder) {
  const asset = (role: VisualRole) => ({
    type: 'asset_id',
    asset_id: uploads[files.findIndex((file) => file.role === role)],
  })
  if (kind === 'aroll')
    return {
      model,
      reference_images: [asset('photo')],
      audio: asset('audio'),
      resolution: '1080p',
      ...(prompt ? { motion_prompt: prompt } : {}),
    }
  const shared = { model, prompt, duration: seconds, resolution: '768p' }
  return files.length
    ? { ...shared, mode: 'image_to_video', image: asset('image') }
    : { ...shared, mode: 'text_to_video', aspect_ratio: aspect }
}

const heygen: VisualAdapter = {
  seconds: { min: 5, max: 30 },
  prompt: { aroll: 1200, broll: 2500 },
  bytes: { photo: 32 * MB, image: 32 * MB, audio: 50 * MB },
  minImageSide: 0,
  model: (kind) => (kind === 'aroll' ? HEYGEN_AVATAR : HEYGEN_VIDEO),
  async upload(access, file) {
    const form = new FormData()
    const extension = file.mimeType.split('/')[1]
    form.set('file', new Blob([new Uint8Array(file.bytes)], { type: file.mimeType }), `${file.role}.${extension}`)
    const body = await callOk(access, heygenUrl(access, '/v3/assets'), {
      method: 'POST',
      headers: heygenHeaders(access),
      body: form,
      detail: heygenDetail,
      timeout: SEND_MS,
    })
    const id = textOf(objectOf(body.data).asset_id)
    if (!id) throw new PlatformError('unsure', 'HeyGen: no asset_id')
    return id
  },
  async submit(access, order) {
    const path = order.kind === 'aroll' ? '/v3/models/avatars' : '/v3/models/videos'
    const body = await callOk(access, heygenUrl(access, path), {
      method: 'POST',
      headers: { ...heygenHeaders(access), 'content-type': 'application/json', 'idempotency-key': order.id },
      body: JSON.stringify(heygenInput(order)),
      detail: heygenDetail,
      timeout: SEND_MS,
    })
    const id = textOf(objectOf(body.data).video_id)
    if (!id) throw new PlatformError('unsure', 'HeyGen: no video_id')
    const url = heygenUrl(access, `/v3/models/videos/${encodeURIComponent(id)}`)
    return { id, statusUrl: url, resultUrl: url, cancelUrl: null }
  },
  async look(access, job) {
    const body = await callOk(access, job.statusUrl, { headers: heygenHeaders(access), detail: heygenDetail })
    const video = objectOf(body.data)
    if (video.status === 'pending') return { state: 'queued', ahead: null }
    if (video.status === 'cancelled' || video.failure_code === 'generation_cancelled') return { state: 'cancelled' }
    if (video.status === 'failed') {
      const detail = [textOf(video.failure_code), textOf(video.failure_message)].filter(Boolean).join(': ')
      return { state: 'failed', detail: cleanDetail(detail, access.key) }
    }
    const url = textOf(video.video_url)
    if (video.status === 'completed' && url) return { state: 'done', url }
    return { state: 'making' }
  },
  async discard(access, upload) {
    const url = heygenUrl(access, `/v3/assets/${encodeURIComponent(upload)}`)
    try {
      await callOk(access, url, { method: 'DELETE', headers: heygenHeaders(access), detail: heygenDetail })
    } catch (error) {
      if (!(error instanceof PlatformError) || error.kind !== 'gone') throw error
    }
  },
}

export const VISUAL_ADAPTERS: Record<VideoPlatform, VisualAdapter> = { fal, heygen }

export function mediaTypeOf(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WAVE') return 'audio/wav'
  if (bytes.toString('latin1', 0, 3) === 'ID3') return 'audio/mpeg'
  if (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0 && ((bytes[1] ?? 0) & 0x06) !== 0) return 'audio/mpeg'
  return null
}

export function aspectOf(width: number, height: number): Aspect {
  const ratio = Math.log(width / height)
  const distance = (aspect: Aspect) => {
    const [w = 1, h = 1] = aspect.split(':').map(Number)
    return Math.abs(Math.log(w / h) - ratio)
  }
  return ASPECTS.reduce((best, aspect) => (distance(aspect) < distance(best) ? aspect : best))
}
