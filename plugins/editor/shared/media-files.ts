export type MediaFileKind = 'video' | 'audio' | 'image'

const KIND_EXTENSIONS: [MediaFileKind, RegExp][] = [
  ['video', /\.(mp4|m4v|mov|webm|mkv|avi|mpe?g)$/i],
  ['audio', /\.(wav|mp3|m4a|aac|ogg|oga|opus|flac|aiff?)$/i],
  ['image', /\.(png|jpe?g|webp|gif|avif|bmp|svg)$/i],
]

export function mediaKindOfPath(path: string): MediaFileKind | null {
  return KIND_EXTENSIONS.find(([, pattern]) => pattern.test(path))?.[0] ?? null
}
