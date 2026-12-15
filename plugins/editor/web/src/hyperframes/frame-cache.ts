import { fetchVideoVersions, frameEvent, subscribeServerEvents } from '@/lib/api'
import { appUrl } from '@/lib/app-url'
import {
  type LocalCacheSite,
  readLocalCacheFiles,
  recheckLocalCacheFiles,
  startLocalCache,
} from '@/local-cache/local-cache'
import { decodePublicPath } from '@/timeline/media'
import type { EditorSettings } from '../../../shared/api'
import { type FrameMediaPayload, FrameVersions } from './frame-media'

const FRAME_STATIC_PATH = 'static'
const PUBLIC_WAIT_MS = 3000

function pathnameOf(href: string) {
  return new URL(href, window.location.origin).pathname
}

export function frameCacheSite(slug: string, projectId: string, versions: FrameVersions): LocalCacheSite {
  return {
    projectId,
    scope: pathnameOf(appUrl(`${slug}/`)),
    prefix: pathnameOf(appUrl(`${slug}/${FRAME_STATIC_PATH}/`)),
    checkUrl: appUrl(`api/hyperframes/${slug}/local-cache/check`),
    versionOf: (path) => versions.get(decodePublicPath(path)),
    serviceWorker: false,
  }
}

export async function framePayload(versions: FrameVersions, original: boolean): Promise<FrameMediaPayload> {
  if (original) return { files: [], versions: {}, original }
  const cached = await readLocalCacheFiles().catch(() => new Map<string, Blob>())
  const files = [...cached].map(([path, blob]): [string, Blob] => [decodePublicPath(path), blob])
  return { files, versions: versions.all(), original }
}

let started: { dir: string; versions: Promise<FrameVersions> } | null = null

async function start(slug: string, dir: string, projectId: string, settings: EditorSettings | null) {
  const versions = new FrameVersions()
  const [published, videos] = await Promise.all([frameEvent('frame-public', dir, PUBLIC_WAIT_MS), fetchVideoVersions()])
  if (published) versions.note(published.files)
  versions.note(videos)
  subscribeServerEvents((event) => {
    if (event.type === 'frame-public' && event.dir === dir)
      recheckLocalCacheFiles(versions.note(event.files, event.sourceChanged))
  })
  await startLocalCache(frameCacheSite(slug, projectId, versions), settings)
  void readLocalCacheFiles().catch(() => null)
  return versions
}

export function startFrameMedia(slug: string, dir: string, projectId: string, settings: EditorSettings | null) {
  if (started?.dir !== dir) started = { dir, versions: start(slug, dir, projectId, settings) }
  return started.versions
}
