import { ASSET_API, ASSETS_PLUGIN_ID, bothOf, copyOf, type LocalizedText, localized, pluginBase } from '@dfs/contracts'
import { useCopy } from '@dfs/ui/lib/language'
import { useEffect, useMemo, useRef, useState } from 'react'
import { fetchLibraryAsset, fetchMediaInfo, useCompressionStatus, useServerEvent } from '@/lib/api'
import { appUrl } from '@/lib/app-url'
import { errorText } from '@/lib/failure'
import { embedded } from '@/lib/host'
import { mediaApiUrl } from '@/lib/media-site'
import { encodePublicPath, publicVersion, usePublicRevision } from '@/remotion/static-files'
import { useAssetEntry } from '@/solo/sources'
import type { CompressedState, MediaInfo, MediaProject, ProjectAssetEntry } from '../../../shared/api'
import { viewerMediaCopy } from '../copy/viewer/viewer-media'
import {
  currentInfo,
  type InfoState,
  infoKeyOf,
  mediaHold,
  mediaTarget,
  originalBlockedText,
  type ViewerFile,
} from './viewer'

const ASSETS_BASE = pluginBase(null, ASSETS_PLUGIN_ID)
const NOT_MEDIA_TEXT = (): string => copyOf(viewerMediaCopy).notMedia

export function useViewerInfo(file: ViewerFile, visible: boolean): InfoState {
  const [revision, setRevision] = useState(0)
  const target = mediaTarget(file)
  usePublicRevision()
  const version = file.publicPath ? publicVersion(file.publicPath) : null
  useServerEvent('public', (event) => {
    if (file.publicPath && Object.hasOwn(event.files, file.publicPath)) setRevision((value) => value + 1)
  })
  const compression = useCompressionStatus()
  const queued = file.publicPath
    ? `${compression?.pending.includes(file.publicPath) ?? false}|${compression?.failed.some((entry) => entry.path === file.publicPath) ?? false}`
    : ''
  const targetPath = target?.path ?? null
  const targetRoot = target?.root ?? null
  const request = useMemo(
    () =>
      targetPath && targetRoot && visible ? { path: targetPath, root: targetRoot, version, revision, queued } : null,
    [targetPath, targetRoot, visible, version, revision, queued],
  )
  const [state, setState] = useState<{ key: string; value: InfoState } | null>(null)
  useEffect(() => {
    if (!request) return
    const controller = new AbortController()
    const key = infoKeyOf(request, request.version)
    fetchMediaInfo(request.path, controller.signal, request.root)
      .then((info) => setState({ key, value: info ? { kind: 'ready', info } : { kind: 'missing' } }))
      .catch((error: Error) => {
        if (!controller.signal.aborted) setState({ key, value: { kind: 'failed', error: errorText(error) } })
      })
    return () => controller.abort()
  }, [request])
  return target ? currentInfo(state, target, version) : { kind: 'outside' }
}

export interface CompressedText {
  text: string
  tone: 'success' | 'warning' | 'danger' | 'muted'
}

export const COMPRESSED_TEXT: Record<CompressedState, { text: LocalizedText; tone: CompressedText['tone'] }> = {
  ready: { text: bothOf(viewerMediaCopy, 'compressed'), tone: 'success' },
  pending: { text: bothOf(viewerMediaCopy, 'pending'), tone: 'warning' },
  failed: { text: bothOf(viewerMediaCopy, 'failed'), tone: 'danger' },
  original: { text: bothOf(viewerMediaCopy, 'original'), tone: 'muted' },
  off: { text: bothOf(viewerMediaCopy, 'off'), tone: 'muted' },
}

export function compressedNow(info: MediaInfo, pending: readonly string[], failed: readonly { path: string }[]) {
  if (pending.includes(info.path)) return 'pending'
  if (failed.some((entry) => entry.path === info.path)) return 'failed'
  return info.compressed
}

export interface ViewerSource {
  url: string | null
  originalUrl: string | null
  original: boolean
  canToggle: boolean
  originalBlocked: string | null
  note: string | null
  notePath?: string | null
  waiting: string | null
  compressed: CompressedText | null
  gone: boolean
}

const EMPTY_SOURCE: ViewerSource = {
  url: null,
  originalUrl: null,
  original: false,
  canToggle: false,
  originalBlocked: null,
  note: null,
  waiting: null,
  compressed: null,
  gone: false,
}

function heldUntilFound(source: ViewerSource, info: InfoState): ViewerSource {
  const hold = mediaHold(info.kind)
  return hold ? { ...source, url: null, waiting: hold, gone: info.kind === 'missing' } : source
}

function versioned(url: string, version: number | string | null) {
  return version === null ? url : `${url}?v=${version}`
}

export function publicSource(
  project: MediaProject,
  publicPath: string,
  state: CompressedState | null,
  wantOriginal: boolean,
): ViewerSource {
  const encoded = encodePublicPath(publicPath)
  const version = publicVersion(publicPath)
  const compressedUrl = versioned(appUrl(`${project.staticPath}/${encoded}`), version)
  const originalUrl = versioned(appUrl(`${project.originalStaticPath}/${encoded}`), version)
  const ready = state === 'ready'
  const original = wantOriginal || !ready
  return {
    url: original ? originalUrl : compressedUrl,
    originalUrl,
    original,
    canToggle: ready,
    originalBlocked: null,
    note: null,
    waiting: null,
    compressed: state ? { ...COMPRESSED_TEXT[state], text: localized(COMPRESSED_TEXT[state].text) } : null,
    gone: false,
  }
}

type LibrarySource =
  | { kind: 'preview'; previewUrl: string; originalUrl: string; originalBlocked: string | null }
  | { kind: 'original'; originalUrl: string }
  | { kind: 'waiting'; message: string }

async function librarySource(entry: ProjectAssetEntry, signal: AbortSignal): Promise<LibrarySource> {
  const fresh = await fetchLibraryAsset(entry.id, signal).catch(() => ({ asset: entry.asset, error: null }))
  const asset = fresh.asset ?? entry.asset
  if (!asset) return { kind: 'waiting', message: fresh.error ?? copyOf(viewerMediaCopy).noAsset }
  const previewUrl = `${ASSETS_BASE}${ASSET_API.preview(asset.id)}`
  const originalUrl = `${ASSETS_BASE}${ASSET_API.file(asset.id)}`
  const head = await fetch(previewUrl, { method: 'HEAD', signal, cache: 'no-store' }).catch(() => null)
  if (head?.status === 200) {
    return { kind: 'preview', previewUrl, originalUrl, originalBlocked: originalBlockedText(asset) }
  }
  if (asset.originalPlayable) return { kind: 'original', originalUrl }
  return { kind: 'waiting', message: copyOf(viewerMediaCopy).compressing }
}

function useLibrarySource(entry: ProjectAssetEntry | null, visible: boolean) {
  const entryKey = entry && entry.state === 'present' && embedded ? entry.id : null
  const [state, setState] = useState<{ id: string; source: LibrarySource } | null>(null)
  const entryRef = useRef(entry)
  entryRef.current = entry
  useEffect(() => {
    const current = entryRef.current
    if (!entryKey || !current || !visible) return
    const controller = new AbortController()
    void librarySource(current, controller.signal).then((source) => {
      if (!controller.signal.aborted) setState({ id: entryKey, source })
    })
    return () => controller.abort()
  }, [entryKey, visible])
  return entryKey && state?.id === entryKey ? state.source : null
}

export function useViewerSource(
  project: MediaProject,
  file: ViewerFile,
  info: InfoState,
  wantOriginal: boolean,
  visible: boolean,
): ViewerSource {
  const copy = useCopy(viewerMediaCopy)

  const compression = useCompressionStatus()
  usePublicRevision()
  const entry = useAssetEntry(file.repoFile ? file.repoPath : null)
  const library = useLibrarySource(entry, visible)
  if (file.publicPath) {
    const state =
      info.kind === 'ready' ? compressedNow(info.info, compression?.pending ?? [], compression?.failed ?? []) : null
    return heldUntilFound(publicSource(project, file.publicPath, state, wantOriginal), info)
  }
  if (file.repoFile) {
    const localUrl = appUrl(`${project.repoFilesPath}/${encodePublicPath(file.repoPath)}`)
    if (entry && embedded) {
      if (!library)
        return { ...EMPTY_SOURCE, originalUrl: localUrl, waiting: entry.state === 'present' ? copy.querying : null }
      if (library.kind === 'preview') {
        const original = wantOriginal && library.originalBlocked === null
        return {
          url: original ? library.originalUrl : library.previewUrl,
          originalUrl: library.originalUrl,
          original,
          canToggle: library.originalBlocked === null,
          originalBlocked: library.originalBlocked,
          note: null,
          waiting: null,
          compressed: { text: copy.libraryCompressed, tone: 'success' },
          gone: false,
        }
      }
      if (library.kind === 'original')
        return {
          url: library.originalUrl,
          originalUrl: library.originalUrl,
          original: true,
          canToggle: false,
          originalBlocked: null,
          note: null,
          waiting: null,
          compressed: { text: copy.libraryPending, tone: 'warning' },
          gone: false,
        }
      return { ...EMPTY_SOURCE, originalUrl: localUrl, waiting: library.message }
    }
    return heldUntilFound(
      {
        url: localUrl,
        originalUrl: localUrl,
        original: true,
        canToggle: false,
        originalBlocked: null,
        note: null,
        waiting: null,
        compressed: { text: copy.noCompressed, tone: 'muted' },
        gone: false,
      },
      info,
    )
  }
  return { ...EMPTY_SOURCE, waiting: NOT_MEDIA_TEXT() }
}

export function waveformUrlOf(file: ViewerFile) {
  if (file.publicPath) {
    const version = publicVersion(file.publicPath)
    const params = new URLSearchParams({ path: encodePublicPath(file.publicPath) })
    if (version !== null) params.set('v', String(version))
    return mediaApiUrl(`waveform?${params}`)
  }
  return file.repoFile
    ? mediaApiUrl(`waveform?${new URLSearchParams({ repo: encodePublicPath(file.repoPath) })}`)
    : null
}
