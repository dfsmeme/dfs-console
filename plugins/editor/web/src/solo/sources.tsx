import { ASSET_API, ASSET_KIND_LABELS, ASSETS_PLUGIN_ID, type AssetBrief, copyOf, pluginBase } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { useCopy } from '@dfs/ui/lib/language'
import { LibraryBig } from 'lucide-react'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { fetchLibraryAsset, useProjectAssets } from '@/lib/api'
import { appUrl } from '@/lib/app-url'
import { embedded, openViewInHost } from '@/lib/host'
import { encodePublicPath, publicFileUrl } from '@/remotion/static-files'
import type { MediaProject, ProjectAssetEntry } from '../../../shared/api'
import { mediaKindOfPath } from '../../../shared/media-files'
import { sourcesCopy } from '../copy/solo/sources'
import type { SoloKind, SoloMedia } from './solo-preview'

export function filesInOf(project: MediaProject) {
  if (project.frameDir === undefined) return 'public'
  return copyOf(sourcesCopy).hfProject(project.publicDir ?? '')
}

export function repoPathOf(project: MediaProject, publicPath: string) {
  return project.publicDir ? `${project.publicDir}/${publicPath}` : publicPath
}

function publicPathIn(project: MediaProject, repoPath: string) {
  const prefix = project.publicDir ? `${project.publicDir}/` : ''
  return repoPath.startsWith(prefix) ? repoPath.slice(prefix.length) : null
}

export function useAssetEntry(repoPath: string | null): ProjectAssetEntry | null {
  const state = useProjectAssets()
  return useMemo(
    () => (repoPath ? (state?.entries.find((entry) => entry.path === repoPath) ?? null) : null),
    [state, repoPath],
  )
}

const ASSETS_BASE = pluginBase(null, ASSETS_PLUGIN_ID)

async function assetMedia(entry: ProjectAssetEntry, kind: SoloKind, signal: AbortSignal): Promise<SoloMedia> {
  const fresh = await fetchLibraryAsset(entry.id, signal).catch(() => ({ asset: entry.asset, error: null }))
  const asset = fresh.asset ?? entry.asset
  if (!asset) return { kind, url: null, waiting: fresh.error ?? copyOf(sourcesCopy).noAsset }
  const preview = `${ASSETS_BASE}${ASSET_API.preview(asset.id)}`
  const head = await fetch(preview, { method: 'HEAD', signal, cache: 'no-store' }).catch(() => null)
  if (head?.status === 200) return { kind, url: preview, waiting: null }
  if (asset.originalPlayable) {
    return { kind, url: `${ASSETS_BASE}${ASSET_API.file(asset.id)}`, waiting: null }
  }
  return { kind, url: null, waiting: copyOf(sourcesCopy).compressing }
}

export function useSoloMedia(project: MediaProject, repoPath: string | null, kind: SoloKind, enabled: boolean) {
  const copy = useCopy(sourcesCopy)

  const entry = useAssetEntry(repoPath)
  const entryRef = useRef(entry)
  entryRef.current = entry
  const [media, setMedia] = useState<SoloMedia | null>(null)
  const publicPath = repoPath ? publicPathIn(project, repoPath) : null
  const entryKey = entry && entry.state === 'present' ? entry.id : null
  useEffect(() => {
    if (!enabled || !repoPath) return
    setMedia(null)
    if (publicPath !== null) {
      setMedia({ kind, url: publicFileUrl(publicPath), waiting: null })
      return
    }
    const controller = new AbortController()
    const current = entryRef.current
    if (entryKey && embedded && current) {
      void assetMedia(current, kind, controller.signal).then((next) => {
        if (!controller.signal.aborted) setMedia(next)
      })
      return () => controller.abort()
    }
    if (mediaKindOfPath(repoPath)) {
      setMedia({ kind, url: appUrl(`${project.repoFilesPath}/${encodePublicPath(repoPath)}`), waiting: null })
      return
    }
    setMedia({ kind, url: null, waiting: copy.notFound(repoPath) })
  }, [enabled, repoPath, publicPath, kind, entryKey, project.repoFilesPath, copy.notFound])
  return media
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-2 py-0.5 text-xs">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-foreground">{children}</dd>
    </div>
  )
}

function OpenInLibrary({ id }: { id: string }) {
  const copy = useCopy(sourcesCopy)

  const [error, setError] = useState<string | null>(null)
  if (!embedded) return <p className="text-[11px] text-muted-foreground">{copy.jumpNeedConsole}</p>
  return (
    <div className="flex flex-col gap-1">
      <Button
        variant="outline"
        size="sm"
        className="self-start"
        onClick={() => {
          setError(null)
          openViewInHost({ plugin: ASSETS_PLUGIN_ID, params: { asset: id } }).catch((caught: Error) =>
            setError(caught.message),
          )
        }}
        data-testid="open-in-library"
      >
        <LibraryBig />
        {copy.openInAssets}
      </Button>
      {error ? <p className="text-xs text-destructive-foreground">{error}</p> : null}
    </div>
  )
}

function assetLines(asset: AssetBrief | null, entry: ProjectAssetEntry) {
  return (
    <>
      <Line label={copyOf(sourcesCopy).asset}>{asset ? asset.name : copyOf(sourcesCopy).notInLibrary}</Line>
      {asset ? <Line label={copyOf(sourcesCopy).kind}>{copyOf(ASSET_KIND_LABELS)[asset.kind]}</Line> : null}
      {asset ? (
        <Line label={copyOf(sourcesCopy).projectUpload}>
          {asset.projectId ? (asset.projectName ?? asset.projectId) : copyOf(sourcesCopy).otherUpload}
        </Line>
      ) : null}
      <Line label={copyOf(sourcesCopy).assetId}>
        <span className="font-mono text-[11px]">{entry.id}</span>
      </Line>
    </>
  )
}

export function AssetLocate({ repoPath, title = copyOf(sourcesCopy).source }: { repoPath: string; title?: string }) {
  const copy = useCopy(sourcesCopy)

  const entry = useAssetEntry(repoPath)
  return (
    <section className="flex flex-col gap-1" aria-label={title} data-testid="asset-locate">
      <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
      {entry ? (
        <>
          <dl className="flex flex-col" data-testid="asset-locate-asset">
            {assetLines(entry.asset, entry)}
            <Line label={copy.location}>
              <span className="break-all font-mono text-[11px]">{repoPath}</span>
            </Line>
          </dl>
          <OpenInLibrary id={entry.id} />
        </>
      ) : (
        <p className="text-xs text-muted-foreground" data-testid="asset-locate-file">
          {copy.projectFile} <span className="break-all font-mono text-[11px] text-foreground">{repoPath}</span>
          {copy.notInLibraryTail}
        </p>
      )}
    </section>
  )
}
