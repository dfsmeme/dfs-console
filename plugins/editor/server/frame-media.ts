import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { copyOf, type EngineProject, ROOT_ENGINE_DIR } from '@dfs/contracts'
import type { MediaRoot, ServerEvent } from '../shared/api.ts'
import type { MediaApi } from './app.ts'
import type { Encoder } from './compression/encoders.ts'
import { CompressionManager } from './compression/manager.ts'
import { requestVersion, sendPublicFile } from './compression/serve.ts'
import { frameMediaCopy } from './copy/frame-media.ts'
import { checkStaticVersions, loopbackStaticProbe } from './local-cache.ts'
import { compressedStateOf, MediaInfoReader } from './media-info.ts'
import { JobQueue } from './media-jobs.ts'
import { ffprobe } from './probe.ts'
import { cacheDirFor } from './project.ts'
import { engineKey } from './repo.ts'
import { splitUrl } from './routing.ts'
import { compressionConfigOf, type EditorSettingsStore } from './settings.ts'
import { decodeSegments, sendMissing, statPublicFile } from './static.ts'
import { ThumbnailMaker } from './thumbnails.ts'
import { descendsFrameDir, isFrameFile } from './watch.ts'
import { waveformFor } from './waveform.ts'

export const FRAME_STATIC_PATH = 'static'
export const FRAME_ORIGINAL_PATH = 'static-orig'
const OUTSIDE_FRAME = (): string => copyOf(frameMediaCopy).ownDirOnly

export interface FrameMediaOptions {
  repoDir: string
  project: EngineProject
  settings: EditorSettingsStore
  loopback: { origin: string; base: string; headers: Record<string, string> }
  publish: (event: ServerEvent) => void
  encode?: Encoder
}

export interface FrameMedia {
  readonly dir: string
  snapshot(): ServerEvent[]
  noteChanged(files: readonly string[]): void
  serve(
    req: IncomingMessage,
    res: ServerResponse,
    rawPath: string,
    query: string,
    headers?: Record<string, string>,
    original?: boolean,
  ): Promise<void>
  check(paths: string[]): ReturnType<typeof checkStaticVersions>
  media: MediaApi
  close(): Promise<void>
}

export function frameStaticBase(base: string, slug: string) {
  return `${base}${slug}/`
}

export function isFrameFilePath(rawPath: string) {
  const segments = decodeSegments(rawPath)
  return segments !== null && segments.length > 0 && segments.every((segment) => !segment.startsWith('.'))
}

export function openFrameMedia(options: FrameMediaOptions): FrameMedia {
  const { project, settings, publish } = options
  const dir = project.dir
  const projectDir = path.join(options.repoDir, dir)
  const cacheDir = cacheDirFor(engineKey(options.repoDir, dir))
  let version = 0
  const compression = new CompressionManager({
    publicDir: projectDir,
    cacheDir,
    descends: descendsFrameDir,
    config: compressionConfigOf(settings.current),
    probe: ffprobe,
    encode: options.encode,
    onStatus: (status) => publish({ type: 'frame-compression', dir, status }),
    onServedChange: (files) => announce(files),
  })
  const stopSettings = settings.onChange((next) => compression.configure(compressionConfigOf(next)))
  const probe = loopbackStaticProbe(
    options.loopback.origin,
    options.loopback.base,
    options.loopback.headers,
    () => version,
  )

  function announce(files: readonly string[]) {
    version += 1
    publish({ type: 'frame-public', dir, files: Object.fromEntries(files.map((file) => [file, version])) })
    return version
  }

  async function serve(
    req: IncomingMessage,
    res: ServerResponse,
    rawPath: string,
    query: string,
    headers: Record<string, string> = {},
    original = false,
  ) {
    if (!isFrameFilePath(rawPath)) return sendMissing(res)
    const found = await statPublicFile(projectDir, rawPath)
    if (!found.ok) return sendMissing(res)
    const params = new URLSearchParams(query)
    return sendPublicFile(req, res, found.source, {
      original: original || params.has('orig'),
      compression,
      version: requestVersion(query),
      headers,
    })
  }

  const mediaQueue = new JobQueue()
  const mediaInfo = new MediaInfoReader()
  const thumbnails = new ThumbnailMaker(cacheDir, mediaQueue)
  const fileIn = async (raw: string) => {
    if (!isFrameFilePath(raw))
      return { ok: false as const, status: 404 as const, error: copyOf(frameMediaCopy).notInProject }
    const found = await statPublicFile(projectDir, raw)
    return found.ok && !isFrameFile(found.source.rel)
      ? { ok: false as const, status: 404 as const, error: copyOf(frameMediaCopy).notInProject }
      : found
  }
  const prefix = dir === ROOT_ENGINE_DIR ? '' : `${dir}/`
  const located = (raw: string, root: MediaRoot) => {
    if (root === 'public') return fileIn(raw)
    return raw.startsWith(prefix) && raw.length > prefix.length
      ? fileIn(raw.slice(prefix.length))
      : Promise.resolve({ ok: false as const, status: 400 as const, error: OUTSIDE_FRAME() })
  }
  const media: MediaApi = {
    waveform: async (raw, root) => {
      const found = await located(raw, root)
      return found.ok ? waveformFor(cacheDir, found.source, mediaQueue) : found
    },
    thumbnails: async (raw, query) => {
      const found = await fileIn(raw)
      if (!found.ok) return found
      const compressed = await compression.compressedFile(found.source.rel)
      return thumbnails.strip(found.source, compressed ?? found.source.file, query)
    },
    info: async (raw, root) => {
      const found = await located(raw, root)
      if (!found.ok) return found
      const decided = await compression.previewOf(found.source.rel)
      const state = compressedStateOf(compression.status(), found.source.rel, decided)
      return { ok: true, info: await mediaInfo.read(found.source, state) }
    },
  }

  compression.start()

  return {
    dir,
    snapshot: () => [
      { type: 'frame-compression', dir, status: compression.status() },
      { type: 'frame-public', dir, files: compression.publishedVersions() },
    ],
    noteChanged: (files) => {
      if (files.length) announce(files)
    },
    serve,
    check: (paths) => checkStaticVersions(paths, probe),
    media,
    close: async () => {
      stopSettings()
      await compression.close()
    },
  }
}

export function frameStaticPath(inner: string, slug: string) {
  const { pathname, query } = splitUrl(inner)
  for (const [name, original] of [
    [FRAME_STATIC_PATH, false],
    [FRAME_ORIGINAL_PATH, true],
  ] as const) {
    const prefix = `/${slug}/${name}/`
    if (pathname.startsWith(prefix)) return { rawPath: pathname.slice(prefix.length), query, original }
  }
  return null
}
