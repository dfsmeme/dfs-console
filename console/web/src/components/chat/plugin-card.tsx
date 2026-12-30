import { localized } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { Card } from '@dfs/ui/components/ui/card'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { Power, RotateCw, TriangleAlert } from 'lucide-react'
import { type ReactNode, useContext, useEffect, useRef, useState } from 'react'
import { pluginIcon } from '@/components/plugin-icon'
import { useShell } from '@/components/shell/shell-context'
import { useTheme } from '@/components/theme-provider'
import { api } from '@/lib/api'
import { openGlobalPlugin, restartGlobalPlugin, useGlobalPlugins } from '@/lib/global-plugins'
import { CARD_DEFAULT_HEIGHT_PX, CARD_MAX_HEIGHT_PX, cardHeight, cardSrc, cardWindow } from '@/lib/plugin-card'
import { markProjectPluginStarting, useProjectEntry } from '@/lib/project-plugins'
import { answerViewRequest, PAGE_OWNER, registerViewPoster } from '@/lib/view-bridge'
import { hostContext, hostContextPoster } from '@/lib/view-messages'
import type { CardItem, PluginStatus, PluginWindowStatus } from '../../../../shared/api'
import { pluginCardCopy } from '../../copy/components/chat/plugin-card'
import { useCopy, useLanguage } from '../../lib/language'
import { ConversationProjectContext, ViewOwnerContext } from './markdown'

function CardFrame({ item, children }: { item: CardItem; children: ReactNode }) {
  return (
    <Card
      render={<section aria-label={item.title} data-plugin-card={item.plugin} />}
      className="gap-0 overflow-hidden rounded-xl p-0 shadow-none before:hidden"
    >
      {children}
    </Card>
  )
}

function CardLine({
  item,
  icon,
  state,
  children,
}: {
  item: CardItem
  icon: ReactNode
  state: string
  children?: ReactNode
}) {
  return (
    <div className="flex min-h-11 items-center gap-2 px-3 py-1.5 text-sm" data-plugin-card-state={state}>
      <span className="flex shrink-0 text-muted-foreground [&_svg]:size-4" aria-hidden="true">
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{item.title}</span>
      {children}
    </div>
  )
}

function restartPlugin(status: PluginStatus, projectId: string | null) {
  if (status.scope === 'global') return restartGlobalPlugin(status.pluginId)
  if (!projectId) return Promise.resolve()
  markProjectPluginStarting(projectId, status.pluginId)
  return api<PluginStatus>(
    `/api/projects/${encodeURIComponent(projectId)}/plugins/${encodeURIComponent(status.pluginId)}/restart`,
    { method: 'POST' },
  )
}

function useStartPlugin(status: PluginStatus | undefined, projectId: string | null) {
  const [starting, setStarting] = useState(false)
  const start = () => {
    if (!status) return
    setStarting(true)
    void restartPlugin(status, projectId)
      .catch(() => {})
      .finally(() => setStarting(false))
  }
  return { starting, start }
}

function CardView({
  item,
  source,
  status,
  view,
  owner,
  projectId,
}: {
  item: CardItem
  source: string
  status: PluginStatus
  view: PluginWindowStatus
  owner: string
  projectId: string | null
}) {
  const copy = useCopy(pluginCardCopy)

  const { resolvedTheme } = useTheme()
  const { wide } = useShell()
  const frameRef = useRef<HTMLIFrameElement>(null)
  const [src] = useState(() => cardSrc(status, view, item, owner, projectId))
  const [height, setHeight] = useState<number | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [context] = useState(() =>
    hostContextPoster((message) => frameRef.current?.contentWindow?.postMessage(message, window.location.origin)),
  )

  const language = useLanguage()
  useEffect(
    () => context.update(hostContext(resolvedTheme, wide, 0, language)),
    [context, resolvedTheme, wide, language],
  )

  useEffect(
    () =>
      registerViewPoster(owner, source, (message) =>
        frameRef.current?.contentWindow?.postMessage(message, window.location.origin),
      ),
    [owner, source],
  )

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const frame = frameRef.current?.contentWindow
      if (!frame || event.source !== frame || event.origin !== window.location.origin) return
      const reported = cardHeight(event.data)
      if (reported !== null) {
        setHeight(reported)
        return
      }
      void answerViewRequest(event.data, owner, source).then((response) => {
        if (response) frame.postMessage(response, window.location.origin)
      })
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [owner, source])

  const shown = height ?? (loaded ? CARD_DEFAULT_HEIGHT_PX : null)
  return (
    <div className="relative">
      {shown === null ? (
        <CardLine item={item} icon={<Spinner />} state="loading">
          <span className="shrink-0 text-muted-foreground text-xs">{copy.loading}</span>
        </CardLine>
      ) : null}
      <iframe
        ref={frameRef}
        title={item.title}
        src={src}
        allow="fullscreen"
        loading="lazy"
        onLoad={() => {
          setLoaded(true)
          context.loaded()
        }}
        style={{ height: shown === null ? 0 : Math.min(shown, CARD_MAX_HEIGHT_PX) }}
        className="block w-full border-0 bg-transparent"
        data-plugin-card-frame
      />
    </div>
  )
}

export function PluginCard({ item, itemId }: { item: CardItem; itemId: string }) {
  const copy = useCopy(pluginCardCopy)

  const owner = useContext(ViewOwnerContext) ?? PAGE_OWNER
  const projectId = useContext(ConversationProjectContext)
  const globals = useGlobalPlugins()
  const { plugins } = useProjectEntry(projectId)
  const status = [...(plugins ?? []), ...(globals ?? [])].find((plugin) => plugin.pluginId === item.plugin)
  const { starting, start } = useStartPlugin(status, projectId)
  const view = cardWindow(status, item)
  const Icon = pluginIcon(view?.icon ?? status?.icon ?? null)
  const opensGlobal = status?.scope === 'global' && status.state === 'stopped' && status.reason === null

  useEffect(() => {
    if (opensGlobal) void openGlobalPlugin(item.plugin).catch(() => {})
  }, [opensGlobal, item.plugin])

  if (!status) {
    const loading = plugins === null || globals === null
    return (
      <CardFrame item={item}>
        <CardLine item={item} icon={loading ? <Spinner /> : <Icon />} state={loading ? 'loading' : 'missing'}>
          {loading ? null : <span className="shrink-0 text-muted-foreground text-xs">{copy.notInstalled}</span>}
        </CardLine>
      </CardFrame>
    )
  }
  if (status.state === 'running' && view) {
    return (
      <CardFrame item={item}>
        <CardView
          item={item}
          source={`card:${itemId}`}
          status={status}
          view={view}
          owner={owner}
          projectId={projectId}
        />
      </CardFrame>
    )
  }
  if (status.state === 'running') {
    return (
      <CardFrame item={item}>
        <CardLine item={item} icon={<Icon />} state="missing">
          <span className="shrink-0 text-muted-foreground text-xs">
            {localized(status.name)}
            {copy.noWindow}
          </span>
        </CardLine>
      </CardFrame>
    )
  }
  if (status.state === 'starting' || opensGlobal) {
    return (
      <CardFrame item={item}>
        <CardLine item={item} icon={<Spinner />} state="starting">
          <span className="shrink-0 text-muted-foreground text-xs">
            {copy.starting}
            {localized(status.name)}
          </span>
        </CardLine>
      </CardFrame>
    )
  }
  const failed = status.state === 'failed'
  return (
    <CardFrame item={item}>
      <CardLine item={item} icon={failed ? <TriangleAlert /> : <Power />} state={failed ? 'failed' : 'stopped'}>
        <span className="hidden shrink-0 text-muted-foreground text-xs sm:inline">
          {failed ? copy.crashed(localized(status.name)) : copy.stopped(localized(status.name))}
        </span>
        <Button size="sm" variant="outline" onClick={start} loading={starting}>
          <RotateCw />
          {failed ? copy.restart(localized(status.name)) : copy.start(localized(status.name))}
        </Button>
      </CardLine>
    </CardFrame>
  )
}
