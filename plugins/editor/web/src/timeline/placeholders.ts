const AUDIO_OR_VIDEO = /\.(wav|mp3|m4a|aac|ogg|oga|opus|flac|mp4|m4v|mov|webm|mkv)$/i
const IMAGE = /\.(png|jpe?g|webp|avif|gif|svg|bmp|ico)$/i
const TRANSPARENT_GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
const SAMPLE_RATE = 8000
const SECONDS = 1

let silence: string | null = null

function silentWav() {
  const samples = SAMPLE_RATE * SECONDS
  const buffer = new ArrayBuffer(44 + samples * 2)
  const view = new DataView(buffer)
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i))
  }
  ascii(0, 'RIFF')
  view.setUint32(4, 36 + samples * 2, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, SAMPLE_RATE, true)
  view.setUint32(28, SAMPLE_RATE * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  ascii(36, 'data')
  view.setUint32(40, samples * 2, true)
  return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }))
}

export function placeholderFor(src: string): string | undefined {
  const path = src.split(/[?#]/)[0] ?? ''
  if (IMAGE.test(path)) return TRANSPARENT_GIF
  if (!AUDIO_OR_VIDEO.test(path)) return undefined
  silence ??= silentWav()
  return silence
}

export const placeholderPreloads: Record<string, string> = new Proxy(
  {},
  {
    get: (_, key) => (typeof key === 'string' ? placeholderFor(key) : undefined),
  },
)
