import { LoadingArea } from '@dfs/ui/components/empty-area'
import { Button } from '@dfs/ui/components/ui/button'
import { Input } from '@dfs/ui/components/ui/input'
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from '@dfs/ui/components/ui/menu'
import { useCopy } from '@dfs/ui/lib/language'
import {
  AppWindow,
  Ellipsis,
  ExternalLink,
  FolderOpen,
  Link,
  PanelBottom,
  Play,
  RotateCw,
  TriangleAlert,
  X,
} from 'lucide-react'
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { PANEL_VIEWS, type PanelPageConfig, type PanelProjects, type PanelView } from '../../../shared/codex-panel'
import { codexPageCopy } from '../copy/codex/page'
import { Whole } from './area'
import { type Away, awayReason, PanelClient, reasonOf, WorkbenchAway, type WorkbenchReply } from './data'
import { type HostContext, type HostLink, inSidebar, Refused } from './host'
import { type Listed, Listing } from './listing'
import { lastPlace, SIDEBAR_PLACE } from './memory'
import { onlyRealInput } from './real-input'
import { coveredHeight, guessedHeight, keepMinimized, readMinimized } from './room'
import { type Target, Workspace } from './workspace'

const BLOCKED_MS = 8000

export interface Opening {
  project: string | null
  view: PanelView | null
}

export function openingOf(value: Record<string, unknown> | null | undefined): Opening {
  const path = typeof value?.path === 'string' ? value.path : ''
  const inPath = /^\/p\/([^/?#]+)/.exec(path)?.[1]
  return {
    project: typeof value?.project === 'string' ? value.project : inPath ? decodeURIComponent(inPath) : null,
    view: PANEL_VIEWS.find((view) => view === value?.view) ?? null,
  }
}

type State =
  | { kind: 'connecting' }
  | { kind: 'ready'; reply: Extract<WorkbenchReply, { state: 'ready' }> }
  | { kind: 'away'; reply: Exclude<WorkbenchReply, { state: 'ready' }> }

interface Note {
  text: string
  gains: Listed['gains'] | null
}

function useRoom(host: HostLink, initial: HostContext, sidebar: boolean) {
  const [rects, setRects] = useState(initial['openai/occludingRects'] ?? null)
  const [minimized, setMinimized] = useState(readMinimized)
  useEffect(() => {
    const stop = host.onContext((context) => {
      if (context['openai/occludingRects']) setRects(context['openai/occludingRects'])
    })
    return () => void stop()
  }, [host])
  const attached = useSyncExternalStore(host.onAttached, host.attached)
  const guessed = sidebar ? guessedHeight(minimized, attached) : 0
  return {
    height: rects ? coveredHeight(rects, innerWidth, innerHeight) : guessed,
    told: rects !== null || !sidebar,
    minimized,
    toggle: () => {
      keepMinimized(!minimized)
      setMinimized(!minimized)
    },
  }
}

export function App({
  host,
  config,
  context,
  opening,
}: {
  host: HostLink
  config: PanelPageConfig
  context: HostContext
  opening: Opening
}) {
  const copy = useCopy(codexPageCopy)
  const client = useMemo(() => new PanelClient(host), [host])
  const listing = useMemo(() => new Listing(client), [client])
  const listed = useSyncExternalStore(listing.subscribe, listing.now)
  const sidebar = inSidebar(context)
  const room = useRoom(host, context, sidebar)
  const [state, setState] = useState<State>({ kind: 'connecting' })
  const [target, setTarget] = useState<Target | null>(null)
  const [frame, setFrame] = useState<string | null>(null)
  const [note, setNote] = useState<Note | null>(null)
  const [link, setLink] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const wanted = useRef(opening)
  const run = useRef(0)
  const { tools, frameOrigin } = config

  const open = useCallback((project: string, view: PanelView | null) => {
    setTarget((now) => ({
      project,
      view: view ?? (now?.project === project ? now.view : 'storyboard'),
      at: Date.now(),
    }))
  }, [])

  const settle = useCallback(
    async (reply: WorkbenchReply) => {
      if (reply.state !== 'ready') return setState({ kind: 'away', reply })
      await listing.refresh()
      const listed = listing.now()
      const { project, view } = wanted.current
      wanted.current = { project: null, view: null }
      setTarget((now) => {
        const place = lastPlace(sidebar ? SIDEBAR_PLACE : listed.thread)
        const allowed = listed.projects.filter(({ access }) => access)
        const only = listed.projects.length === 1 ? listed.projects : allowed.length === 1 ? allowed : []
        const id = project ?? now?.project ?? place?.project ?? only[0]?.id
        if (!id || (!project && !listed.projects.some((entry) => entry.id === id))) return null
        const kept = now?.project === id ? now.view : place?.project === id ? place.view : null
        return { project: id, view: view ?? kept ?? 'storyboard', at: Date.now() }
      })
      setState({ kind: 'ready', reply })
    },
    [listing, sidebar],
  )

  const connect = useCallback(
    async (tool: string) => {
      run.current += 1
      const current = run.current
      try {
        const reply = await host.tool<WorkbenchReply>(tool, { path: '/' })
        if (current === run.current) await settle(reply)
      } catch (problem) {
        if (current !== run.current) return
        setState({
          kind: 'away',
          reply: problem instanceof WorkbenchAway ? problem.workbench : { state: 'failed', message: reasonOf(problem) },
        })
      }
    },
    [host, settle],
  )

  const say = useCallback((text: string) => setNote({ text, gains: null }), [])

  useEffect(() => onlyRealInput(window, () => say(copy.onlyUser)), [copy, say])

  const leave = useCallback((reply: Away) => setState({ kind: 'away', reply }), [])

  const reconnect = () => {
    setState({ kind: 'connecting' })
    void connect(tools.connect)
  }

  useEffect(() => void connect(tools.connect), [connect, tools.connect])

  useEffect(() => {
    const go = (next: Opening) => {
      setFrame(null)
      if (next.project) open(next.project, next.view)
    }
    const stopResult = host.onResult((result) => go(openingOf(result)))
    const stopNavigate = host.onNavigate((url) => go(openingOf({ path: url })))
    return () => {
      stopResult()
      stopNavigate()
    }
  }, [host, open])

  const path = target ? `/p/${encodeURIComponent(target.project)}` : '/'
  const attempt = async (action: () => Promise<void>) => {
    setNote(null)
    setLink(null)
    try {
      await action()
    } catch (problem) {
      say(reasonOf(problem))
    }
  }
  const getLink = async () => {
    try {
      const { url } = await host.tool<{ url: string }>(tools.link, { path })
      return url
    } catch (problem) {
      const text = copy.linkFailed(reasonOf(problem))
      if (!(problem instanceof Refused)) throw new Error(text)
      await listing.refresh().catch(() => {})
      setNote({ text, gains: listing.now().gains })
      return null
    }
  }
  const openBrowser = () =>
    attempt(async () => {
      const { opened } = await host.tool<{ opened: boolean }>(tools.browser, { path })
      if (opened) return
      if (sidebar) return say(copy.cannotOpen)
      const url = await getLink()
      if (url) await host.rpc('ui/open-link', { url })
    })
  const copyLink = () =>
    attempt(async () => {
      const url = await getLink()
      if (!url) return
      try {
        await navigator.clipboard.writeText(url)
        say(copy.copied)
      } catch {
        setLink(url)
        say(copy.copyFailed)
      }
    })
  const embeddable = state.kind === 'ready' && frameOrigin !== null && state.reply.embedOrigin === frameOrigin
  const openFull = () =>
    attempt(async () => {
      const reply = await host.tool<WorkbenchReply>(tools.connect, { path })
      if (reply.state !== 'ready') return settle(reply)
      const { url } = await host.tool<{ url: string | null }>(tools.link, { path, kind: 'embed' })
      if (url) setFrame(url)
      else await settle(reply)
    })

  const noted = note && (note.gains === null || note.gains === listed.gains) ? note.text : null
  const notes =
    noted || link ? (
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-1.5 text-sm" role="status">
        <span className="min-w-0 flex-1 wrap-break-word">{noted}</span>
        {link ? (
          <Input
            size="sm"
            readOnly
            className="w-full"
            aria-label={copy.linkLabel}
            value={link}
            onFocus={(event) => event.currentTarget.select()}
          />
        ) : null}
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={copy.close}
          onClick={() => {
            setNote(null)
            setLink(null)
          }}
        >
          <X />
        </Button>
      </div>
    ) : null

  const menu = (
    <Menu>
      <MenuTrigger render={<Button size="icon-sm" variant="ghost" aria-label={copy.more} />}>
        <Ellipsis />
      </MenuTrigger>
      <MenuPopup align="end">
        {embeddable ? (
          <MenuItem onClick={() => void openFull()}>
            <AppWindow />
            {copy.fullWorkbench}
          </MenuItem>
        ) : null}
        <MenuItem onClick={() => void openBrowser()}>
          <ExternalLink />
          {copy.openBrowser}
        </MenuItem>
        {sidebar ? null : (
          <MenuItem onClick={() => void copyLink()}>
            <Link />
            {copy.copyLink}
          </MenuItem>
        )}
        {room.told ? null : (
          <>
            <MenuSeparator />
            <MenuItem onClick={room.toggle}>
              <PanelBottom />
              {room.minimized ? copy.moreRoom : copy.lessRoom}
            </MenuItem>
          </>
        )}
      </MenuPopup>
    </Menu>
  )

  let body: ReactNode
  if (frame)
    body = (
      <FullWorkbench
        url={frame}
        ready={config.ready}
        onBack={() => setFrame(null)}
        onRetry={() => void openFull()}
        onBrowser={() => void openBrowser()}
      />
    )
  else if (state.kind === 'connecting') body = <LoadingArea title={copy.connecting} />
  else if (state.kind === 'away')
    body = (
      <AwayArea
        reply={state.reply}
        starting={starting}
        onRetry={reconnect}
        onStart={() => {
          setStarting(true)
          void connect(tools.start).finally(() => setStarting(false))
        }}
      />
    )
  else if (target)
    body = (
      <Workspace
        key={target.project}
        client={client}
        listing={listing}
        listed={listed}
        target={target}
        sidebar={sidebar}
        onAway={leave}
        onProject={(project) => open(project, null)}
        menu={menu}
      />
    )
  else body = <ProjectList listed={listed} onOpen={(project) => open(project, null)} menu={menu} />

  return (
    <div
      className="flex h-full flex-col bg-background text-foreground"
      style={{ paddingBottom: room.height } satisfies CSSProperties}
    >
      {notes}
      {body}
    </div>
  )
}

function AwayArea({
  reply,
  starting,
  onRetry,
  onStart,
}: {
  reply: Exclude<WorkbenchReply, { state: 'ready' }>
  starting: boolean
  onRetry: () => void
  onStart: () => void
}) {
  const copy = useCopy(codexPageCopy)
  if (reply.state === 'stopped')
    return (
      <Whole icon={<Play />} title={copy.stoppedTitle} description={awayReason(reply) || undefined} status>
        <Button size="lg" loading={starting} onClick={onStart}>
          {copy.start}
        </Button>
      </Whole>
    )
  return (
    <Whole
      icon={<TriangleAlert />}
      title={reply.state === 'outdated' ? copy.outdatedTitle : copy.failedTitle}
      description={reply.state === 'outdated' ? copy.outdatedDesc : awayReason(reply)}
      status
    >
      <Button size="lg" onClick={onRetry}>
        <RotateCw />
        {copy.retry}
      </Button>
    </Whole>
  )
}

function ProjectList({
  listed,
  onOpen,
  menu,
}: {
  listed: PanelProjects
  onOpen: (project: string) => void
  menu: ReactNode
}) {
  const copy = useCopy(codexPageCopy)
  return (
    <>
      <header className="flex items-center gap-2 border-b px-4 py-2">
        <h1 className="min-w-0 flex-1 truncate font-semibold text-sm">{copy.projects}</h1>
        {menu}
      </header>
      <main className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {listed.projects.length ? (
          <ul className="mx-auto grid w-full max-w-4xl grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-2 p-4">
            {listed.projects.map((project) => (
              <li key={project.id}>
                <Button
                  variant="outline"
                  size="xl"
                  className="w-full justify-start"
                  data-testid="project"
                  onClick={() => onOpen(project.id)}
                >
                  <FolderOpen />
                  <span className="truncate">{project.name}</span>
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <Whole icon={<FolderOpen />} title={copy.noProjects} description={copy.noProjectsDesc} />
        )}
      </main>
    </>
  )
}

function FullWorkbench({
  url,
  ready,
  onBack,
  onRetry,
  onBrowser,
}: {
  url: string
  ready: string
  onBack: () => void
  onRetry: () => void
  onBrowser: () => void
}) {
  const copy = useCopy(codexPageCopy)
  const frame = useRef<HTMLIFrameElement>(null)
  const [shown, setShown] = useState(false)
  const [blocked, setBlocked] = useState(false)

  useEffect(() => {
    setShown(false)
    setBlocked(false)
    const timer = setTimeout(() => setBlocked(true), BLOCKED_MS)
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.origin !== new URL(url).origin) return
      if (event.data?.type !== ready) return
      clearTimeout(timer)
      setBlocked(false)
      setShown(true)
    }
    addEventListener('message', receive)
    return () => {
      clearTimeout(timer)
      removeEventListener('message', receive)
    }
  }, [url, ready])

  return (
    <>
      <header className="flex items-center border-b px-4 py-1.5">
        <Button size="sm" variant="ghost" onClick={onBack}>
          {copy.backToPanel}
        </Button>
      </header>
      {shown ? null : blocked ? (
        <Whole icon={<TriangleAlert />} title={copy.blockedTitle} description={copy.blockedDesc} status>
          <div className="flex flex-wrap justify-center gap-2">
            <Button size="lg" onClick={onRetry}>
              <RotateCw />
              {copy.retry}
            </Button>
            <Button size="lg" variant="outline" onClick={onBrowser}>
              <ExternalLink />
              {copy.openBrowser}
            </Button>
          </div>
        </Whole>
      ) : (
        <LoadingArea title={copy.connecting} />
      )}
      <iframe
        ref={frame}
        src={url}
        title="DFS Console"
        allow="clipboard-read; clipboard-write; fullscreen; autoplay"
        className={shown ? 'min-h-0 w-full flex-1 border-0' : 'hidden'}
      />
    </>
  )
}
