import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { copyOf, type EngineProject, ROOT_ENGINE_DIR } from '@dfs/contracts'
import { splitUrl } from '@dfs/plugin-server/routing'
import type { MediaRoot, ServerEvent } from '../shared/api.ts'
import { mediaKindOfPath } from '../shared/media-files.ts'
import type { MediaApi } from './app.ts'
import type { Encoder } from './compression/encoders.ts'
import { CompressionManager } from './compression/manager.ts'
import { requestVersion, sendPublicFile } from './compression/serve.ts'
import type { FindPreview } from './compression/video-previews.ts'
import { frameMediaCopy } from './copy/frame-media.ts'
import { checkStaticVersions, loopbackStaticProbe } from './local-cache.ts'
import { compressedStateOf, MediaInfoReader } from './media-info.ts'
import { JobQueue } from './media-jobs.ts'
import { ffprobe } from './probe.ts'
import { cacheDirFor } from './project.ts'
import { engineKey } from './repo.ts'
import { compressionConfigOf, type EditorSettingsStore } from './settings.ts'
import { decodeSegments, sendMissing, statPublicFile } from './static.ts'
import { ThumbnailMaker } from './thumbnails.ts'
import { descendsFrameDir, isFrameViewerFile } from './watch.ts'
import { waveformFor } from './waveform.ts'

export const FRAME_STATIC_PATH = 'static'
export const FRAME_ORIGINAL_PATH = 'static-orig'
export const FRAME_REPO_PATH = 'repo-files'

export interface FrameMediaOptions {
  findPreview?: FindPreview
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
    repo?: boolean,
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
    findPreview: options.findPreview,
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

  function announce(files: readonly string[], sourceChanged = false) {
    version += 1
    publish({
      type: 'frame-public',
      dir,
      sourceChanged,
      files: Object.fromEntries(files.map((file) => [file, version])),
    })
    return version
  }

  async function serve(
    req: IncomingMessage,
    res: ServerResponse,
    rawPath: string,
    query: string,
    headers: Record<string, string> = {},
    original = false,
    repo = false,
  ) {
    if (!isFrameFilePath(rawPath)) return sendMissing(res)
    const found = repo ? await repoFile(rawPath) : await statPublicFile(projectDir, rawPath)
    if (!found.ok) return sendMissing(res)
    const params = new URLSearchParams(query)
    return sendPublicFile(req, res, found.source, {
      original: repo || original || params.has('orig'),
      compression,
      version: requestVersion(query),
      headers,
    })
  }

  async function repoFile(raw: string) {
    const missing = { ok: false as const, status: 404 as const, error: copyOf(frameMediaCopy).notInProject }
    if (!isFrameFilePath(raw) || !isFrameViewerFile(raw) || !mediaKindOfPath(raw)) return missing
    const found = await statPublicFile(options.repoDir, raw)
    return found.ok ? found : missing
  }

  const mediaQueue = new JobQueue()
  const mediaInfo = new MediaInfoReader()
  const thumbnails = new ThumbnailMaker(cacheDir, mediaQueue)
  const fileIn = async (raw: string) => {
    if (!isFrameFilePath(raw))
      return { ok: false as const, status: 404 as const, error: copyOf(frameMediaCopy).notInProject }
    const found = await statPublicFile(projectDir, raw)
    return found.ok && !isFrameViewerFile(found.source.rel)
      ? { ok: false as const, status: 404 as const, error: copyOf(frameMediaCopy).notInProject }
      : found
  }
  const prefix = dir === ROOT_ENGINE_DIR ? '' : `${dir}/`
  const located = (raw: string, root: MediaRoot) => {
    if (root === 'public') return fileIn(raw)
    return raw.startsWith(prefix) && raw.length > prefix.length ? fileIn(raw.slice(prefix.length)) : repoFile(raw)
  }
  const media: MediaApi = {
    videoVersions: () => compression.videoVersions(),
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
      if (files.length) announce(files, true)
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
  for (const [name, original, repo] of [
    [FRAME_STATIC_PATH, false, false],
    [FRAME_ORIGINAL_PATH, true, false],
    [FRAME_REPO_PATH, true, true],
  ] as const) {
    const prefix = `/${slug}/${name}/`
    if (pathname.startsWith(prefix)) return { rawPath: pathname.slice(prefix.length), query, original, repo }
  }
  return null
}
