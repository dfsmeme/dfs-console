import {
  copyOf,
  localized,
  VIEW_CLOSE,
  VIEW_COMPOSE,
  VIEW_OPEN,
  VIEW_OPEN_LINK,
  type ViewParams,
  viewParamsQuery,
} from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { SegmentedControl, SegmentedControlItem } from '@dfs/ui/components/ui/segmented-control'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useEscapeClear } from '@dfs/ui/lib/select-all'
import { cn } from '@dfs/ui/lib/utils'
import { Maximize, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { pluginIcon } from '@/components/plugin-icon'
import { PluginPane } from '@/components/plugin-pane'
import { currentDeck, slotMatches } from '@/lib/deck'
import { openGlobalPlugin, restartGlobalPlugin, useGlobalPlugins } from '@/lib/global-plugins'
import { conversationOwner } from '@/lib/item-open'
import { navigate } from '@/lib/router'
import { conversationPath, pagePath } from '@/lib/routes'
import { latestThreadOf, useThreads } from '@/lib/threads'
import { composeReady } from '@/lib/view-bridge'
import { viewQuery } from '@/lib/view-open'
import { tabIdOf } from '@/lib/work-panel'
import type { PluginStatus } from '../../../../shared/api'
import { libraryLayerCopy } from '../../copy/components/shell/library-layer'
import { useCopy } from '../../lib/language'
import { type PageActionItem, PageActions } from './page-actions'
import { useShell } from './shell-context'
import type { SidebarConversation } from './sidebar'

const LAYER_KEY = 'library'

export interface LibraryTarget {
  projectId: string
  owner: string
}

export function useLibraryLayer(conversation: SidebarConversation | null) {
  const { threads } = useThreads()
  const [target, setTarget] = useState<LibraryTarget | null>(null)
  const latest = useRef({ conversation, threads })
  latest.current = { conversation, threads }
  const close = useCallback(() => setTarget(null), [])
  const open = useCallback((projectId: string) => {
    const { conversation: current, threads: known } = latest.current
    const place = {
      projectId,
      threadId: current?.projectId === projectId ? current.threadId : latestThreadOf(known, projectId),
    }
    const slot = currentDeck().slots.find((candidate) => slotMatches(candidate, place))
    if (slot && composeReady(slot.key)) {
      setTarget({ projectId, owner: slot.key })
      return
    }
    navigate(conversationPath(projectId, place.threadId))
    conversationOwner(projectId)
      .then((owner) => setTarget({ projectId, owner }))
      .catch((error: Error) =>
        toastManager.add({
          type: 'error',
          title: copyOf(libraryLayerCopy).openFailed,
          description: error.message,
        }),
      )
  }, [])
  return { target, open, close }
}

function conversationOf(owner: string) {
  const slot = currentDeck().slots.find((candidate) => candidate.key === owner)
  return slot ? conversationPath(slot.projectId, slot.threadId) : null
}

export function pickLibraries(globals: readonly PluginStatus[] | null) {
  return (globals ?? []).filter((plugin) => plugin.workspace?.pick)
}

function LibraryPane({
  status,
  target,
  active,
  onActions,
  onParams,
  onLeave,
}: {
  status: PluginStatus
  target: LibraryTarget
  active: boolean
  onActions: (actions: PageActionItem[]) => void
  onParams: (params: ViewParams) => void
  onLeave: (method: string) => void
}) {
  const [restarting, setRestarting] = useState(false)
  const { pluginId } = status
  useEffect(() => {
    void openGlobalPlugin(pluginId).catch(() => {})
  }, [pluginId])
  const restart = () => {
    setRestarting(true)
    restartGlobalPlugin(pluginId)
      .catch(() => {})
      .finally(() => setRestarting(false))
  }
  return (
    <div
      className={cn('flex min-h-0 min-w-0 flex-1 flex-col', !active && 'hidden')}
      inert={!active}
      data-library-pane={pluginId}
    >
      <PluginPane
        status={status}
        onRestart={restart}
        restarting={restarting}
        query={viewQuery(target.projectId, viewParamsQuery(status.workspace?.pick), target.owner)}
        owner={target.owner}
        source={tabIdOf(pluginId, LAYER_KEY)}
        shown={active}
        onPageActions={onActions}
        onViewParams={onParams}
        onLeave={onLeave}
      />
    </div>
  )
}

export function LibraryLayer({
  target,
  inConversation,
  onClose,
}: {
  target: LibraryTarget
  inConversation: boolean
  onClose: () => void
}) {
  const copy = useCopy(libraryLayerCopy)
  const { showChat } = useShell()
  const libraries = pickLibraries(useGlobalPlugins())
  const [chosen, setChosen] = useState<string | null>(null)
  const [opened, setOpened] = useState<readonly string[]>([])
  const [actions, setActions] = useState<Record<string, PageActionItem[]>>({})
  const shownParams = useRef<Record<string, ViewParams>>({})
  const box = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const keepFocus = useRef(false)
  const shown = libraries.find((plugin) => plugin.pluginId === chosen) ?? libraries[0]
  const shownId = shown?.pluginId ?? null
  const mounted = libraries.filter(({ pluginId }) => pluginId === shownId || opened.includes(pluginId))
  const nameOf = (plugin: PluginStatus | undefined) =>
    localized(plugin?.workspace?.library ?? plugin?.name) ?? copy.opening
  const name = nameOf(shown)
  const Icon = pluginIcon(shown?.icon ?? null)

  useEscapeClear(true, onClose)

  useEffect(() => {
    if (shownId && !opened.includes(shownId)) setOpened([...opened, shownId])
  }, [shownId, opened])

  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null
    box.current?.focus({ preventScroll: true })
    return () => {
      if (keepFocus.current) return
      requestAnimationFrame(() => before?.isConnected && before.focus({ preventScroll: true }))
    }
  }, [])

  const onLeave = (method: string) => {
    if (method === VIEW_COMPOSE) {
      keepFocus.current = true
      const path = inConversation ? null : conversationOf(target.owner)
      if (path) navigate(path)
      showChat(true)
      onClose()
    } else if (method === VIEW_OPEN || method === VIEW_OPEN_LINK || method === VIEW_CLOSE) onClose()
  }

  const organize: PageActionItem | null = shownId
    ? {
        id: 'organize',
        label: copy.organize,
        icon: <Maximize />,
        onClick: () => navigate(pagePath(shownId, null, viewParamsQuery(shownParams.current[shownId] ?? {}))),
      }
    : null

  return (
    <div
      className="fade-in-0 fixed inset-0 z-30 flex animate-in bg-black/32 backdrop-blur-sm duration-200 motion-reduce:animate-none sm:px-[clamp(12px,calc(18vw-150px),112px)] sm:py-[clamp(12px,5vh,56px)]"
      data-library-layer={shownId ?? ''}
    >
      <div aria-hidden="true" className="absolute inset-0" onClick={onClose} data-library-layer-backdrop />
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={name}
        tabIndex={-1}
        className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background shadow-lg/5 outline-none sm:rounded-2xl sm:border"
      >
        <header className="relative flex h-12 shrink-0 items-center gap-2 overflow-hidden border-b px-4 max-sm:px-3">
          {libraries.length > 1 ? null : (
            <span className="flex shrink-0 text-muted-foreground" aria-hidden="true">
              <Icon className="size-4" />
            </span>
          )}
          <h2
            ref={title}
            className={cn('min-w-0 truncate font-medium text-sm leading-5', libraries.length > 1 && 'sr-only')}
          >
            {name}
          </h2>
          {libraries.length > 1 ? (
            <SegmentedControl size="sm" aria-label={copy.libraries} className="min-w-0 shrink" data-library-switch>
              {libraries.map((plugin) => {
                const ItemIcon = pluginIcon(plugin.icon ?? null)
                const current = plugin.pluginId === shownId
                return (
                  <SegmentedControlItem
                    key={plugin.pluginId}
                    aria-pressed={current}
                    data-pressed={current ? '' : undefined}
                    onClick={() => setChosen(plugin.pluginId)}
                    data-library-choice={plugin.pluginId}
                  >
                    <ItemIcon aria-hidden="true" />
                    <span className="truncate">{nameOf(plugin)}</span>
                  </SegmentedControlItem>
                )
              })}
            </SegmentedControl>
          ) : null}
          <div className="min-w-0 flex-1" />
          <PageActions
            actions={[...(organize ? [organize] : []), ...(shownId ? (actions[shownId] ?? []) : [])]}
            title={title}
            fit
          />
          <Button
            variant="ghost"
            size="icon-sm"
            className="-me-1.5"
            aria-label={copy.close}
            title={copy.close}
            onClick={onClose}
            data-library-layer-close
          >
            <X />
          </Button>
        </header>
        {mounted.map((plugin) => (
          <LibraryPane
            key={plugin.pluginId}
            status={plugin}
            target={target}
            active={plugin.pluginId === shownId}
            onActions={(next) => setActions((all) => ({ ...all, [plugin.pluginId]: next }))}
            onParams={(params) => {
              shownParams.current[plugin.pluginId] = params
            }}
            onLeave={onLeave}
          />
        ))}
      </div>
    </div>
  )
}
