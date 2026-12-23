import { CONTRACTS_COPY } from './copy.ts'
import { copyOf } from './i18n.ts'

export const WEB_ENTRY = 'index.html'
export const WEB_VIDEO_META = 'dfs-video'
export const WEB_VIDEO_FPS_MAX = 120
export const WEB_VIDEO_SIDE_MAX = 8192
export const WEB_VIDEO_SECONDS_MAX = 4 * 60 * 60

export interface WebVideo {
  width: number
  height: number
  fps: number
  duration: number
}

export type WebVideoRead = { ok: true; video: WebVideo } | { ok: false; error: string }

const COMMENT = /<!--[\s\S]*?-->/g
const META = /<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi

function attributeOf(tag: string, name: string) {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(tag)
  return match ? (match[1] ?? match[2] ?? match[3] ?? '') : null
}

function contentOf(html: string) {
  for (const [tag] of html.replace(COMMENT, '').matchAll(META)) {
    if (attributeOf(tag, 'name')?.trim().toLowerCase() === WEB_VIDEO_META) return attributeOf(tag, 'content') ?? ''
  }
  return null
}

export function declaresWebVideo(html: string) {
  return contentOf(html) !== null
}

export function webVideoFrames({ fps, duration }: Pick<WebVideo, 'fps' | 'duration'>) {
  return Math.max(1, Math.round(duration * fps))
}

export function readWebVideo(html: string): WebVideoRead {
  const copy = copyOf(CONTRACTS_COPY)
  const content = contentOf(html)
  if (content === null) return { ok: false, error: copy.webVideoMissing(WEB_ENTRY, WEB_VIDEO_META) }
  const fields = new Map(
    content.split(/[,;]/).map((part) => {
      const [name = '', value = ''] = part.split('=')
      return [name.trim().toLowerCase(), value.trim()]
    }),
  )
  const number = (name: string) => (fields.get(name) ? Number(fields.get(name)) : Number.NaN)
  const video = {
    width: number('width'),
    height: number('height'),
    fps: number('fps'),
    duration: number('duration'),
  }
  const side = (value: number) => Number.isInteger(value) && value > 0 && value <= WEB_VIDEO_SIDE_MAX && value % 2 === 0
  if (!side(video.width) || !side(video.height)) return { ok: false, error: copy.webVideoSize(WEB_VIDEO_SIDE_MAX) }
  if (!(video.fps > 0 && video.fps <= WEB_VIDEO_FPS_MAX))
    return { ok: false, error: copy.webVideoFps(WEB_VIDEO_FPS_MAX) }
  if (!(video.duration > 0 && video.duration <= WEB_VIDEO_SECONDS_MAX))
    return { ok: false, error: copy.webVideoDuration }
  return { ok: true, video }
}
