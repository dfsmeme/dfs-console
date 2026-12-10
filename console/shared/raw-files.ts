const TEXT = 'text/plain; charset=utf-8'

const RAW_FILE_TYPES: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  ogv: 'video/ogg',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  flac: 'audio/flac',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  pdf: 'application/pdf',
  txt: TEXT,
  md: TEXT,
  json: TEXT,
  csv: TEXT,
  srt: TEXT,
  vtt: TEXT,
  log: TEXT,
  ts: TEXT,
  tsx: TEXT,
  js: TEXT,
  jsx: TEXT,
  mjs: TEXT,
  cjs: TEXT,
  py: TEXT,
  sh: TEXT,
  css: TEXT,
  html: TEXT,
  xml: TEXT,
  yml: TEXT,
  yaml: TEXT,
  toml: TEXT,
}

export function rawFileType(path: string) {
  const name = path.split('/').pop() ?? ''
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return null
  return RAW_FILE_TYPES[name.slice(dot + 1).toLowerCase()] ?? null
}

export function rawFilePath(projectId: string, path: string) {
  return `/api/projects/${encodeURIComponent(projectId)}/files/raw?path=${encodeURIComponent(path)}`
}
