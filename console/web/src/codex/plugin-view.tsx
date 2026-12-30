import {
  type ComposeRef,
  copyOf,
  type HostMessage,
  type HostResponse,
  LOCALES,
  parseViewNotification,
  parseViewRequest,
  VIEW_COMPOSE,
  VIEW_CREATE_PROJECT,
  VIEW_DELEGATE,
  VIEW_MESSAGE,
  VIEW_OPEN,
  VIEW_REVIEW,
  VIEW_SELECTION,
  VIEW_UPDATE_MODEL_CONTEXT,
  type ViewOpenRequest,
  viewRequestId,
} from '@dfs/contracts'
import { LoadingArea } from '@dfs/ui/components/empty-area'
import { Button } from '@dfs/ui/components/ui/button'
import { useCopy, useLanguage } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { RotateCw, TriangleAlert } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type PageActionItem, pageActionItems } from '@/components/shell/page-actions'
import { ViewModalShade } from '@/components/view-modal-shade'
import { hostContext, hostContextPoster, viewParamsMessage, visibilityMessage } from '@/lib/view-messages'
import { modalDismissMessage, viewModalChange } from '@/lib/view-modal'
import { pageActionMessage, viewPageActions } from '@/lib/view-page-actions'
import type { PagePlugin } from '../../../shared/codex-panel'
import { codexPageCopy } from '../copy/codex/page'
import { Whole } from './area'
import type { PluginBridge } from './bridge'
import { reasonOf } from './data'
import { mountPage } from './page-frame'

const WIDE_FROM = 768

export interface ViewDelivery {
  params: Readonly<Record<string, string>>
  at: number
}

export interface PluginViewProps {
  plugin: PagePlugin
  bridge: PluginBridge
  url: string
  delivery: ViewDelivery | null
  shown: boolean
  dark: boolean
  onRefs: (refs: readonly ComposeRef[]) => Promise<void>
  onSelected: (refs: readonly ComposeRef[]) => void
  onOpen: (request: ViewOpenRequest['params']) => string | null
  onActions: (actions: PageActionItem[]) => void
  onBlocked: () => void
  onError: (error: unknown) => void
  onLink: (url: string) => void
  onRefuse: () => void
}

async function answer(data: unknown, { onRefs, onOpen }: PluginViewProps): Promise<HostResponse | null> {
  const id = viewRequestId(data)
  if (id === null) return null
  const request = parseViewRequest(data)
  const refused = (message: string): HostResponse => ({ id, error: { message } })
  const copy = copyOf(codexPageCopy)
  switch (request?.method) {
    case VIEW_UPDATE_MODEL_CONTEXT:
      return { id, result: {} }
    case VIEW_OPEN: {
      const error = onOpen(request.params)
      return error ? refused(error) : { id, result: { opened: true } }
    }
    case VIEW_COMPOSE: {
      const { refs } = request.params
      if (!refs?.length) return refused(copy.askAssistant)
      try {
        await onRefs(refs)
        return { id, result: { composed: true } }
      } catch (error) {
        return refused(reasonOf(error))
      }
    }
    case VIEW_REVIEW:
      return request.params.kind === 'subscribe' ? { id, result: { count: 0, limited: false } } : refused(copy.onlyFull)
    case VIEW_CREATE_PROJECT:
      return refused(copy.createProject)
    case VIEW_DELEGATE:
    case VIEW_MESSAGE:
      return refused(copy.askAssistant)
    default:
      return refused(copy.onlyFull)
  }
}

export function PluginView(props: PluginViewProps) {
  const copy = useCopy(codexPageCopy)
  const language = useLanguage()
  const { plugin, bridge, url, delivery, shown, dark } = props
  const frame = useRef<HTMLIFrameElement>(null)
  const latest = useRef({ ...props, language })
  latest.current = { ...props, language }
  const [state, setState] = useState<'loading' | 'ready'>('loading')
  const [failure, setFailure] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [stale, setStale] = useState(false)
  const [modal, setModal] = useState(false)
  const [shares, setShares] = useState<ReadonlyMap<object, number>>(new Map())
  const [wide, setWide] = useState(false)

  const post = useCallback((message: HostMessage | HostResponse) => {
    frame.current?.contentWindow?.postMessage(message, location.origin)
  }, [])
  const context = useMemo(() => hostContextPoster(post), [post])

  useEffect(() => {
    const element = frame.current
    if (!element) return
    const observer = new ResizeObserver(() => {
      if (element.clientWidth) setWide(element.clientWidth >= WIDE_FROM)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  useEffect(
    () => context.update(hostContext(dark ? 'dark' : 'light', wide, 0, language)),
    [context, dark, wide, language],
  )
  useEffect(() => {
    if (state === 'ready') post(visibilityMessage(shown))
  }, [post, shown, state])

  const [opened] = useState(delivery)
  useEffect(() => {
    if (state === 'ready' && delivery && delivery !== opened) post(viewParamsMessage(delivery.params))
  }, [post, delivery, opened, state])

  useEffect(() => {
    void attempt
    const element = frame.current
    if (!element) return
    setState('loading')
    setFailure(null)
    setStale(false)
    const ready = () => {
      if (!element.contentDocument?.getElementById('root')) return
      context.loaded()
      post(visibilityMessage(latest.current.shown))
      setState('ready')
    }
    element.addEventListener('load', ready)
    const stop = mountPage(
      element,
      new URL(url, location.origin),
      {
        bridge,
        origin: location.origin,
        look: () => ({ dark: latest.current.dark, locale: LOCALES[latest.current.language] }),
        onBlocked: () => latest.current.onBlocked(),
        onError: (error) => latest.current.onError(error),
        onLoading: (key, share) =>
          setShares((known) => {
            const next = new Map(known)
            if (share === null) next.delete(key)
            else next.set(key, share)
            return next
          }),
        openLink: (link) => latest.current.onLink(link),
        onStale: () => setStale(true),
        refuse: () => latest.current.onRefuse(),
      },
      (error) => {
        latest.current.onError(error)
        setFailure(reasonOf(error))
      },
    )
    return () => {
      stop()
      element.removeEventListener('load', ready)
      latest.current.onActions([])
      latest.current.onSelected([])
      setModal(false)
      setShares(new Map())
    }
  }, [bridge, url, attempt, context, post])

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.origin !== location.origin) return
      const open = viewModalChange(event.data)
      if (open !== null) return setModal(open)
      const actions = viewPageActions(event.data)
      if (actions) return latest.current.onActions(pageActionItems(actions, (id) => post(pageActionMessage(id))))
      const notice = parseViewNotification(event.data)
      if (notice?.method === VIEW_SELECTION) return latest.current.onSelected(notice.params.refs)
      void answer(event.data, latest.current).then((reply) => reply && post(reply))
    }
    addEventListener('message', receive)
    return () => removeEventListener('message', receive)
  }, [post])

  const [share] = shares.values()
  return (
    <div className={cn('relative flex min-h-0 flex-1 flex-col', !shown && 'hidden')} data-plugin-view={plugin}>
      {stale ? (
        <div className="flex items-center gap-2 border-b bg-info/8 px-4 py-1 text-sm" role="alert">
          <span className="min-w-0 flex-1">{copy.renewed}</span>
          <Button size="xs" variant="outline" onClick={() => setAttempt(attempt + 1)}>
            {copy.reload}
          </Button>
        </div>
      ) : null}
      <iframe
        key={attempt}
        ref={frame}
        title={copy[plugin]}
        className={cn('min-h-0 w-full flex-1 border-0', state === 'loading' && 'invisible')}
      />
      {failure !== null ? (
        <div className="absolute inset-0 flex flex-col">
          <Whole icon={<TriangleAlert />} title={copy.readFailed} description={failure} status>
            <Button size="lg" onClick={() => setAttempt(attempt + 1)}>
              <RotateCw />
              {copy.refresh}
            </Button>
          </Whole>
        </div>
      ) : state === 'loading' ? (
        <div className="absolute inset-0 flex flex-col">
          <LoadingArea title={copy.loading} />
        </div>
      ) : null}
      {share === undefined ? null : (
        <span className="absolute start-3 bottom-3 rounded-md bg-black/70 px-2.5 py-1 text-sm text-white" role="status">
          {copy.loadingVideo(Math.round(share * 100))}
        </span>
      )}
      {modal && shown ? (
        <ViewModalShade frameRef={frame} onDismiss={(reason) => post(modalDismissMessage(reason))} />
      ) : null}
    </div>
  )
}
