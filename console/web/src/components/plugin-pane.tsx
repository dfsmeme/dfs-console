import {
  CITATION_AVAILABILITY,
  copyOf,
  errorParts,
  localized,
  type ModalDismissReason,
  parseViewNotification,
  VIEW_CLOSE,
  VIEW_PARAMS_CHANGED,
  VIEW_WINDOW_BAR,
  type ViewParams,
  viewParamsOfQuery,
} from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@dfs/ui/components/ui/empty'
import { ScrollArea } from '@dfs/ui/components/ui/scroll-area'
import { Power, Puzzle, RotateCw, TriangleAlert } from 'lucide-react'
import { type ReactNode, type RefObject, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { AreaFailure, EmptyArea, LoadingArea } from '@/components/empty-area'
import { type PageActionItem, pageActionItems } from '@/components/shell/page-actions'
import { useShell } from '@/components/shell/shell-context'
import { useTheme } from '@/components/theme-provider'
import { ViewModalShade } from '@/components/view-modal-shade'
import { useViewBottomInset, WindowBarContext } from '@/components/work-panel/view-insets'
import { CitationRegistryContext } from '@/lib/citation'
import { endRefDrag, forgetRefDrags, noteRefDrag, viewRefDrag } from '@/lib/ref-drag'
import {
  answerViewRequest,
  hostContext,
  hostContextPoster,
  PAGE_OWNER,
  registerViewPoster,
  viewParamsMessage,
  visibilityMessage,
} from '@/lib/view-bridge'
import { modalDismissMessage, viewModalChange } from '@/lib/view-modal'
import { pageActionMessage, viewPageActions } from '@/lib/view-page-actions'
import type { ViewDelivery } from '@/lib/work-panel'
import type { PluginStatus } from '../../../shared/api'
import { pluginPaneCopy } from '../copy/components/plugin-pane'
import { useCopy, useLanguage } from '../lib/language'

const VIEW_LOAD_TIMEOUT_MS = 15_000
const VIEW_CHECK_INTERVAL_MS = 1_000
const SILENT_TAGS = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'LINK'])

function viewShowsContent(frame: HTMLIFrameElement | null) {
  try {
    const body = frame?.contentDocument?.body
    if (!body) return false
    if (body.querySelector('img, svg, canvas, video, iframe')) return true
    return [...body.children].some((child) => !SILENT_TAGS.has(child.tagName) && child.textContent?.trim())
  } catch {
    return false
  }
}

function useStalledView(frameRef: RefObject<HTMLIFrameElement | null>) {
  const [stalled, setStalled] = useState(false)
  useEffect(() => {
    const startedAt = Date.now()
    const timer = setInterval(() => {
      if (viewShowsContent(frameRef.current)) {
        setStalled(false)
        clearInterval(timer)
      } else if (Date.now() - startedAt >= VIEW_LOAD_TIMEOUT_MS) setStalled(true)
    }, VIEW_CHECK_INTERVAL_MS)
    return () => clearInterval(timer)
  }, [frameRef])
  return stalled
}

export interface ViewBarInfo {
  name: string
  icon: ReactNode
}

const STOPPED_UNKNOWN = (): string => copyOf(pluginPaneCopy).unknownReason
export function ViewBar({ bar }: { bar: ViewBarInfo | null }) {
  if (!bar) return null
  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4" data-view-bar>
      <span className="flex shrink-0 text-muted-foreground [&_svg]:size-4" aria-hidden="true">
        {bar.icon}
      </span>
      <h2 className="min-w-0 flex-1 truncate font-medium text-sm leading-5">{bar.name}</h2>
    </header>
  )
}

function StalledView({ title, bar, onReload }: { title: string; bar: ViewBarInfo | null; onReload: () => void }) {
  const copy = useCopy(pluginPaneCopy)

  return (
    <div className="absolute inset-0 flex flex-col bg-background" data-plugin-stalled>
      <ViewBar bar={bar} />
      <EmptyArea>
        <AreaFailure title={copy.loadFailed(title)} message={copy.blank(VIEW_LOAD_TIMEOUT_MS / 1000)}>
          <Button size="lg" onClick={onReload}>
            <RotateCw />
            {copy.reload}
          </Button>
        </AreaFailure>
      </EmptyArea>
    </div>
  )
}

function PluginView({
  title,
  bar,
  src,
  owner,
  source,
  delivery,
  shown,
  onReload,
  onPageActions,
  onViewParams,
  onLeave,
  onSharedBar,
}: {
  title: string
  bar: ViewBarInfo | null
  src: string
  owner: string
  source: string
  delivery: ViewDelivery | null
  shown: boolean | null
  onReload: () => void
  onPageActions?: (actions: PageActionItem[]) => void
  onViewParams?: (params: ViewParams) => void
  onLeave?: (method: string) => void
  onSharedBar?: (shared: boolean) => void
}) {
  const { resolvedTheme } = useTheme()
  const { wide } = useShell()
  const frameRef = useRef<HTMLIFrameElement>(null)
  const stalled = useStalledView(frameRef)
  const [initialSrc] = useState(src)
  const [mountedNonce] = useState(() => delivery?.nonce ?? 0)
  const loaded = useRef(false)
  const unsent = useRef<string | null>(null)
  const [modal, setModal] = useState(false)
  const [context] = useState(() =>
    hostContextPoster((message) => frameRef.current?.contentWindow?.postMessage(message, window.location.origin)),
  )

  const registry = useContext(CitationRegistryContext)
  const citation = useRef<{ registration: string; clear: () => void } | null>(null)
  const windowBar = useContext(WindowBarContext)
  const [sharedBar, setSharedBar] = useState(false)
  const sharedBarRef = useRef(onSharedBar)
  sharedBarRef.current = onSharedBar
  useEffect(() => {
    sharedBarRef.current?.(sharedBar)
    return () => sharedBarRef.current?.(false)
  }, [sharedBar])
  const bottomInset = useViewBottomInset()
  const language = useLanguage()
  useEffect(
    () => context.update({ ...hostContext(resolvedTheme, wide, bottomInset, language), windowBar }),
    [context, resolvedTheme, wide, bottomInset, language, windowBar],
  )

  useEffect(
    () =>
      registerViewPoster(owner, source, (message) => {
        frameRef.current?.contentWindow?.postMessage(message, window.location.origin)
      }),
    [owner, source],
  )

  const sendParams = useCallback((query: string) => {
    const params = viewParamsOfQuery(query)
    const frame = frameRef.current?.contentWindow
    if (params && frame) frame.postMessage(viewParamsMessage(params), window.location.origin)
  }, [])

  const nonce = delivery?.nonce ?? 0
  const params = delivery?.params ?? ''
  useEffect(() => {
    if (nonce === mountedNonce) return
    if (loaded.current) sendParams(params)
    else unsent.current = params
  }, [nonce, params, mountedNonce, sendParams])

  const shownRef = useRef(shown)
  shownRef.current = shown
  const sendVisibility = useCallback(() => {
    const visible = shownRef.current
    if (visible === null) return
    frameRef.current?.contentWindow?.postMessage(visibilityMessage(visible), window.location.origin)
  }, [])
  useEffect(() => {
    if (loaded.current && shown !== null) sendVisibility()
  }, [shown, sendVisibility])

  const dismissModal = useCallback((reason: ModalDismissReason) => {
    frameRef.current?.contentWindow?.postMessage(modalDismissMessage(reason), window.location.origin)
  }, [])

  const pageActionsRef = useRef(onPageActions)
  pageActionsRef.current = onPageActions
  useEffect(() => () => pageActionsRef.current?.([]), [])

  const viewParamsRef = useRef(onViewParams)
  viewParamsRef.current = onViewParams
  const leaveRef = useRef(onLeave)
  leaveRef.current = onLeave

  const onLoad = () => {
    citation.current?.clear()
    citation.current = null
    loaded.current = true
    forgetRefDrags(owner)
    setModal(false)
    pageActionsRef.current?.([])
    context.loaded()
    sendVisibility()
    if (unsent.current === null) return
    sendParams(unsent.current)
    unsent.current = null
  }

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const frame = frameRef.current?.contentWindow
      if (!frame || event.source !== frame || event.origin !== window.location.origin) return
      if (event.data?.method === CITATION_AVAILABILITY) {
        const notice = parseViewNotification(event.data)
        if (!registry || !loaded.current || notice?.method !== CITATION_AVAILABILITY) return
        const { registration, enabled } = notice.params
        if (enabled && citation.current?.registration !== registration) {
          citation.current = {
            registration,
            clear: registry.register(source, registration, (message) =>
              frame.postMessage(message, window.location.origin),
            ),
          }
        } else if (!enabled && citation.current?.registration === registration) {
          citation.current.clear()
          citation.current = null
        }
        return
      }
      if (event.data?.method === VIEW_WINDOW_BAR) {
        const notification = parseViewNotification(event.data)
        if (notification?.method === VIEW_WINDOW_BAR) setSharedBar(notification.params.enabled)
        return
      }
      if (event.data?.method === VIEW_PARAMS_CHANGED) {
        const notification = parseViewNotification(event.data)
        if (notification?.method === VIEW_PARAMS_CHANGED) viewParamsRef.current?.(notification.params.params)
        return
      }
      if (event.data?.method === VIEW_CLOSE) {
        if (parseViewNotification(event.data)?.method === VIEW_CLOSE) leaveRef.current?.(VIEW_CLOSE)
        return
      }
      const modalOpen = viewModalChange(event.data)
      if (modalOpen !== null) {
        setModal(modalOpen)
        return
      }
      const drag = viewRefDrag(event.data)
      if (drag) {
        if (drag.kind === 'started') {
          noteRefDrag({ ref: drag.ref, owner, post: (message) => frame.postMessage(message, window.location.origin) })
        } else endRefDrag(drag.token)
        return
      }
      const actions = viewPageActions(event.data)
      if (actions !== null) {
        pageActionsRef.current?.(
          pageActionItems(actions, (id) => frame.postMessage(pageActionMessage(id), window.location.origin)),
        )
        return
      }
      void answerViewRequest(event.data, owner, source).then((response) => {
        if (!response) return
        frame.postMessage(response, window.location.origin)
        if (!('error' in response)) leaveRef.current?.(event.data.method)
      })
    }
    window.addEventListener('message', onMessage)
    return () => {
      citation.current?.clear()
      citation.current = null
      window.removeEventListener('message', onMessage)
      forgetRefDrags(owner)
    }
  }, [owner, source, registry])

  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col"
      data-shared-bar={(windowBar && sharedBar) || undefined}
      style={windowBar && sharedBar ? { marginTop: -windowBar.height } : undefined}
    >
      <iframe
        ref={frameRef}
        title={title}
        src={initialSrc}
        allow="fullscreen"
        onLoad={onLoad}
        className="min-h-0 w-full flex-1 border-0 bg-transparent"
      />
      {stalled ? <StalledView title={title} bar={bar} onReload={onReload} /> : null}
      {modal ? <ViewModalShade frameRef={frameRef} onDismiss={dismissModal} /> : null}
    </div>
  )
}

export function PluginPane({
  status,
  viewUrl,
  onRestart,
  restarting,
  query = '',
  owner = PAGE_OWNER,
  source,
  delivery = null,
  shown = null,
  bar = null,
  onPageActions,
  onViewParams,
  onLeave,
  onSharedBar,
}: {
  status: PluginStatus | undefined
  viewUrl?: string
  onRestart: () => void
  restarting: boolean
  query?: string
  owner?: string
  source?: string
  delivery?: ViewDelivery | null
  shown?: boolean | null
  bar?: ViewBarInfo | null
  onPageActions?: (actions: PageActionItem[]) => void
  onViewParams?: (params: ViewParams) => void
  onLeave?: (method: string) => void
  onSharedBar?: (shared: boolean) => void
}) {
  const copy = useCopy(pluginPaneCopy)

  const [reloads, setReloads] = useState(0)
  if (!status) {
    return (
      <>
        <ViewBar bar={bar} />
        <EmptyArea>
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Puzzle />
              </EmptyMedia>
              <EmptyTitle className="font-semibold text-lg leading-7">{copy.noPlugins}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        </EmptyArea>
      </>
    )
  }
  if (status.state === 'running') {
    return (
      <PluginView
        key={`${viewUrl ?? status.viewUrl}#${reloads}`}
        title={localized(status.name)}
        bar={bar}
        src={(viewUrl ?? status.viewUrl) + query}
        owner={owner}
        source={source ?? status.pluginId}
        delivery={delivery}
        shown={shown}
        onReload={() => setReloads((count) => count + 1)}
        onPageActions={onPageActions}
        onViewParams={onViewParams}
        onLeave={onLeave}
        onSharedBar={onSharedBar}
      />
    )
  }
  if (status.state === 'starting') {
    return (
      <>
        <ViewBar bar={bar} />
        <LoadingArea title={copy.startingName(localized(status.name))} />
      </>
    )
  }
  const failed = status.state === 'failed'
  const reason = errorParts(status.reason ?? (failed ? STOPPED_UNKNOWN() : ''))
  const detail = [reason.detail, status.logTail.join('\n')].filter(Boolean).join('\n\n')
  return (
    <>
      <ViewBar bar={bar} />
      <ScrollArea className="min-h-0 flex-1" fill data-plugin-stopped>
        <EmptyArea className="h-full">
          <AreaFailure
            icon={failed ? <TriangleAlert /> : <Power />}
            title={failed ? copy.crashed(localized(status.name)) : copy.stopped(localized(status.name))}
            message={reason.message}
            detail={detail}
          >
            <Button size="lg" onClick={onRestart} loading={restarting}>
              <RotateCw />
              {restarting
                ? copy.starting
                : failed
                  ? copy.restart(localized(status.name))
                  : copy.start(localized(status.name))}
            </Button>
          </AreaFailure>
        </EmptyArea>
      </ScrollArea>
    </>
  )
}
