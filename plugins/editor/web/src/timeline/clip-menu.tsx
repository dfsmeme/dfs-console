import { ASSETS_PLUGIN_ID, copyOf } from '@dfs/contracts'
import { ContextMenuGroup, ContextMenuSeparator } from '@dfs/ui/components/ui/context-menu'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { Copy, ExternalLink, FileSearch, LibraryBig, MessageSquarePlus, Play, Repeat } from 'lucide-react'
import { Fragment, type ReactNode, type SyntheticEvent, useMemo } from 'react'
import { MenuRow, MenuTitle } from '@/components/menu-parts'
import { PageMenu, usePageMenu } from '@/components/page-menu'
import { appUrl } from '@/lib/app-url'
import { copyPath } from '@/lib/clipboard'
import { embedded, openViewInHost } from '@/lib/host'
import { encodePublicPath } from '@/remotion/static-files'
import { repoPathOf, useAssetEntry } from '@/solo/sources'
import { openViewer, viewerRequestFor } from '@/viewer/open-viewer'
import { fileNameOf } from '@/viewer/viewer'
import type { MediaProject } from '../../../shared/api'
import { clipMenuViewCopy } from '../copy/timeline/clip-menu'
import { type ClipMenuAction, type ClipMenuEntry, clipMenuModel } from './clip-menu-model'
import type { LoopRange } from './loop'
import type { PathOf } from './references'
import type { TimelineItem, Track } from './tracks'

export interface ClipMenuDeps {
  project: MediaProject
  pathOf: PathOf
  loopRange: LoopRange | null
  onLoopRange: (range: LoopRange | null) => void
  onPlayFrom: (frame: number, gesture: SyntheticEvent) => void
  onAssistant: (item: TimelineItem) => void
}

const ICONS: Record<ClipMenuAction, ReactNode> = {
  view: <FileSearch />,
  play: <Play />,
  loop: <Repeat />,
  assistant: <MessageSquarePlus />,
  library: <LibraryBig />,
  copy: <Copy />,
  original: <ExternalLink />,
}

function failed(error: Error) {
  toastManager.add({ title: copyOf(clipMenuViewCopy).openFailed, description: error.message, type: 'error' })
}

export function ClipMenuContent({
  item,
  deps,
  inlineReason,
}: {
  item: TimelineItem
  deps: ClipMenuDeps
  inlineReason: boolean
}) {
  const { project, pathOf } = deps
  const path = pathOf(item.src)
  const repoPath = path ? repoPathOf(project, path) : null
  const assetEntry = useAssetEntry(repoPath)
  const looping = deps.loopRange?.key === item.key

  const groups = clipMenuModel({
    item,
    path,
    embedded,
    looping,
    asset: assetEntry !== null,
  })

  const run = (action: ClipMenuAction, event: SyntheticEvent) => {
    switch (action) {
      case 'assistant':
        return deps.onAssistant(item)
      case 'view':
        if (path) openViewer(viewerRequestFor(project, item, path)).catch(failed)
        return
      case 'play':
        return deps.onPlayFrom(item.from, event)
      case 'loop':
        return deps.onLoopRange(looping ? null : { key: item.key, from: item.from, to: item.to, label: item.label })
      case 'library':
        if (assetEntry) openViewInHost({ plugin: ASSETS_PLUGIN_ID, params: { asset: assetEntry.id } }).catch(failed)
        return
      case 'copy':
        if (path) void copyPath(path)
        return
    }
  }

  const render = (entry: ClipMenuEntry) => (
    <MenuRow
      key={entry.action}
      id={entry.action}
      icon={ICONS[entry.action]}
      label={entry.label}
      disabled={entry.disabled}
      inlineReason={inlineReason}
      link={
        entry.action === 'original' && path
          ? { href: appUrl(`${project.originalStaticPath}/${encodePublicPath(path)}`) }
          : null
      }
      onRun={(event) => run(entry.action, event)}
    />
  )

  return (
    <>
      <MenuTitle full={path ?? item.src ?? item.label}>{path ? fileNameOf(path) : item.label}</MenuTitle>
      {groups.map((group, index) => (
        <Fragment key={group[0]?.action ?? index}>
          <ContextMenuSeparator />
          <ContextMenuGroup>{group.map(render)}</ContextMenuGroup>
        </Fragment>
      ))}
    </>
  )
}

export const CLIP_PANEL_MENU = 'clip-panel'

export function PanelClipMenu({
  tracks,
  deps,
  selected,
}: {
  tracks: readonly Track[]
  deps: ClipMenuDeps
  selected: TimelineItem | null
}) {
  const { menu, close } = usePageMenu(CLIP_PANEL_MENU)
  const items = useMemo(
    () => new Map(tracks.flatMap((track) => track.items.map((item) => [item.key, item] as const))),
    [tracks],
  )
  return (
    <PageMenu menu={menu} close={close} testId="panel-clip-menu">
      {(state) => {
        const item = items.get(state.key) ?? (selected?.key === state.key ? selected : null)
        return item ? (
          <ClipMenuContent
            key={`${item.key}:${state.opened}`}
            item={item}
            deps={deps}
            inlineReason={state.openedBy !== 'mouse'}
          />
        ) : null
      }}
    </PageMenu>
  )
}
