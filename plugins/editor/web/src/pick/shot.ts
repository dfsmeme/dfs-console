import { copyOf } from '@dfs/contracts'
import { appUrl } from '@/lib/app-url'
import { shotCopy } from '../copy/pick/shot'
import type { Box } from './layers'

export type Still = { ok: true; image: Blob } | { ok: false; error: string }

export const SHOT_QUALITY = 0.85
export const STILL_MAX_EDGE = 1280
const BOX_COLOR = '#ff2d55'

export function stillUrl(compositionId: string, frame: number) {
  return appUrl(`api/still?composition=${encodeURIComponent(compositionId)}&frame=${frame}`)
}

export function fetchStill(compositionId: string, frame: number): Promise<Still> {
  return fetchStillFrom(stillUrl(compositionId, frame))
}

export async function fetchStillFrom(url: string): Promise<Still> {
  try {
    const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store' })
    if (!res.ok || res.headers.get('content-type')?.includes('application/json')) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null
      return { ok: false, error: body?.error ?? copyOf(shotCopy).status(res.status) }
    }
    return { ok: true, image: await res.blob() }
  } catch (error) {
    return { ok: false, error: (error as Error).message || copyOf(shotCopy).unknown }
  }
}

export function warmStills() {
  void fetch(appUrl('api/still/warm'), { method: 'POST', credentials: 'same-origin' }).catch(() => {})
}

export function boxOnImage(
  box: Box,
  composition: { width: number; height: number },
  image: { width: number; height: number },
) {
  const sx = image.width / composition.width
  const sy = image.height / composition.height
  const x = Math.max(0, Math.min(image.width, box.x * sx))
  const y = Math.max(0, Math.min(image.height, box.y * sy))
  const right = Math.max(x, Math.min(image.width, (box.x + box.width) * sx))
  const bottom = Math.max(y, Math.min(image.height, (box.y + box.height) * sy))
  const line = Math.max(2, Math.round(Math.max(image.width, image.height) / 240))
  return { x, y, width: right - x, height: bottom - y, line }
}

export function toBase64(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  }
  return btoa(binary)
}

export function fittedSize(width: number, height: number, maxEdge: number) {
  const scale = Math.min(1, maxEdge / Math.max(width, height, 1))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

function drawLabel(
  context: CanvasRenderingContext2D,
  label: string,
  spot: { x: number; y: number } | null,
  size: { width: number; height: number },
) {
  const font = Math.max(16, Math.round(Math.max(size.width, size.height) / 28))
  const pad = Math.round(font * 0.35)
  context.font = `bold ${font}px sans-serif`
  context.textBaseline = 'top'
  const width = context.measureText(label).width + pad * 2
  const height = font + pad * 2
  const at = spot ?? { x: pad, y: pad }
  const x = Math.max(0, Math.min(size.width - width, at.x))
  const y = spot && spot.y >= height ? spot.y - height : Math.max(0, Math.min(size.height - height, at.y))
  context.fillStyle = BOX_COLOR
  context.fillRect(x, y, width, height)
  context.fillStyle = '#ffffff'
  context.fillText(label, x + pad, y + pad)
}

export function imageBlob(image: { data: string; mimeType: string }) {
  const binary = atob(image.data)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  return new Blob([bytes], { type: image.mimeType })
}

export async function boxedShot(
  image: Blob,
  box: Box | null,
  composition: { width: number; height: number },
  maxEdge = Number.POSITIVE_INFINITY,
  label: string | null = null,
) {
  const bitmap = await createImageBitmap(image)
  const canvas = document.createElement('canvas')
  const size = fittedSize(bitmap.width, bitmap.height, maxEdge)
  canvas.width = size.width
  canvas.height = size.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error(copyOf(shotCopy).noCanvas)
  context.drawImage(bitmap, 0, 0, size.width, size.height)
  bitmap.close()
  const drawn = box ? boxOnImage(box, composition, canvas) : null
  if (drawn) {
    context.strokeStyle = BOX_COLOR
    context.lineWidth = drawn.line
    context.strokeRect(drawn.x, drawn.y, drawn.width, drawn.height)
  }
  if (label) drawLabel(context, label, drawn, canvas)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', SHOT_QUALITY))
  if (!blob) throw new Error(copyOf(shotCopy).encodeFailed)
  return { data: toBase64(await blob.arrayBuffer()), mimeType: 'image/jpeg' as const }
}
