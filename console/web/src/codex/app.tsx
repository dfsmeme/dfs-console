import { LoadingArea } from '@dfs/ui/components/empty-area'
import { Button } from '@dfs/ui/components/ui/button'
import { Input } from '@dfs/ui/components/ui/input'
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from '@dfs/ui/components/ui/menu'
import { useCopy } from '@dfs/ui/lib/language'
import { AppWindow, Ellipsis, ExternalLink, Link, PanelBottom, Play, RotateCw, TriangleAlert, X } from 'lucide-react'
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
import { PANEL_VIEWS, type PanelPageConfig, type PanelView } from '../../../shared/codex-panel'
import { codexPageCopy } from '../copy/codex/page'
import { Whole } from './area'
import { PluginBridge } from './bridge'
import { type Away, awayReason, PanelClient, reasonOf, WorkbenchAway, type WorkbenchReply } from './data'
import { type HostContext, type HostLink, inSidebar, Refused } from './host'
import { type Listed, Listing } from './listing'
import { lastPlace, SIDEBAR_PLACE } from './memory'
import { onlyRealInput } from './real-input'
import { coveredHeight, guessedHeight, keepMinimized, readMinimized } from './room'
import { needsProject, workbenchPath } from './views'
import { type Target, Workspace } from './workspace'

const BLOCKED_MS = 8000

const OFFER_MS = 2 * 60_000

const CARRY_TRIES = 3
const CARRY_AGAIN_MS = 1000

export interface Opening {
  project: string | null
  view: PanelView | null
  wanted: string | null
}

export function openingOf(value: Record<string, unknown> | null | undefined, now = Date.now()): Opening {
  const asked = value?.wanted as { project?: unknown; at?: unknown } | undefined
  const path = typeof value?.path === 'string' ? value.path : ''
  const inPath = /^\/p\/([^/?#]+)/.exec(path)?.[1]
  const wanted = value?.view ?? /^\/g\/([^/?#]+)/.exec(path)?.[1]
  return {
    project: typeof value?.project === 'string' ? value.project : inPath ? decodeURIComponent(inPath) : null,
    view: PANEL_VIEWS.find((view) => view === wanted) ?? null,
    wanted: typeof asked?.project === 'string' && now - Number(asked.at) < OFFER_MS ? asked.project : null,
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

function useDark(host: HostLink) {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  useEffect(() => {
    const stop = host.onContext(({ theme }) => {
      if (theme) setDark(theme === 'dark')
    })
    return () => void stop()
  }, [host])
  return dark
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
  const bridge = useMemo(() => new PluginBridge(client), [client])
  const dark = useDark(host)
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
  const [offer, setOffer] = useState<string | null>(null)
  const wanted = useRef(opening)
  const follows = listed.grants && listed.own && !sidebar
  const held = useRef<{ project: string | null; tries: number; busy: boolean } | null>(null)
  const followed = useRef<string | null>(null)
  const run = useRef(0)
  const targeted = useRef<string | null>(null)
  targeted.current = target?.project ?? null
  const { tools, frameOrigin } = config

  const viewing = useRef<PanelView | null>(null)
  const [shownView, setShownView] = useState<PanelView>('assets')
  const onView = useCallback((view: PanelView) => {
    viewing.current = view
    setShownView(view)
  }, [])
  const open = useCallback(
    (project: string | null, view: PanelView | null, params: Readonly<Record<string, string>> = {}) =>
      setTarget({ project, view: view ?? viewing.current ?? 'storyboard', params, at: Date.now() }),
    [],
  )

  const settle = useCallback(
    async (reply: WorkbenchReply) => {
      if (reply.state !== 'ready') return setState({ kind: 'away', reply })
      await listing.refresh()
      const { projects, bound, grants, own: known, thread } = listing.now()
      const { project, view, wanted: asked } = wanted.current
      wanted.current = { project: null, view: null, wanted: null }
      const own = grants && known && !sidebar
      if (own) {
        followed.current = bound.project
        setOffer((now) => asked ?? now)
      }
      setTarget((now) => {
        const place = lastPlace(sidebar ? SIDEBAR_PLACE : known ? thread : null)
        const listed = (id: string | null | undefined) => projects.some((entry) => entry.id === id)
        const kept = now ?? (place && (own || place.project === null || listed(place.project)) ? place : null)
        const id = own ? (held.current ?? bound).project : (project ?? kept?.project ?? null)
        const stay = kept?.project === id || !project ? (viewing.current ?? kept?.view) : null
        return {
          project: id,
          view: view ?? stay ?? (id ? 'storyboard' : 'assets'),
          params: {},
          at: Date.now(),
        }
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

  const leave = useCallback((reply: Away) => setState({ kind: 'away', reply }), [])
  const say = useCallback((text: string) => setNote({ text, gains: null }), [])

  const nameOf = useCallback(
    (id: string | null) => listing.now().projects.find((entry) => entry.id === id)?.name ?? '',
    [listing],
  )
  const { bound, choosing } = listed
  const ready = state.kind === 'ready'
  useEffect(() => {
    const hand = held.current
    if (!ready || !follows || choosing) return
    if (hand) {
      if (hand.busy) return
      hand.busy = true
      if (bound.origin === 'opened' && bound.project !== hand.project) setOffer(bound.project)
      const failed = (problem: unknown) => {
        if (held.current !== hand) return
        if (problem instanceof WorkbenchAway) {
          hand.busy = false
          return leave(problem.workbench)
        }
        hand.tries += 1
        if (hand.tries < CARRY_TRIES) {
          setTimeout(() => {
            hand.busy = false
            listing.refresh().catch(failed)
          }, CARRY_AGAIN_MS)
          return
        }
        held.current = null
        open(listing.now().bound.project, null)
        say(copy.bindFailed(reasonOf(problem)))
      }
      listing.choose(hand.project, true).then(() => {
        if (held.current === hand) held.current = null
      }, failed)
      return
    }
    if (followed.current === bound.project) return
    followed.current = bound.project
    if (targeted.current === bound.project) return
    const { project, origin } = bound
    const toProject = origin === 'opened' && viewing.current && !needsProject(viewing.current)
    open(project, toProject ? 'storyboard' : null)
    say(project ? copy.moved(nameOf(project), origin) : origin === 'gone' ? copy.chosenGone : copy.unbound)
  }, [ready, follows, choosing, bound, open, say, nameOf, copy, listing, leave])

  const choose = useCallback(
    (project: string | null, view: PanelView | null, params: Readonly<Record<string, string>> = {}) => {
      open(project, view, params)
      if (!follows) {
        held.current = sidebar ? null : { project, tries: 0, busy: false }
        return
      }
      held.current = null
      setOffer(null)
      setNote(null)
      listing.choose(project).catch((problem) => {
        open(listing.now().bound.project, view)
        say(copy.bindFailed(reasonOf(problem)))
      })
    },
    [open, follows, sidebar, listing, say, copy],
  )
  const create = useCallback(
    async (slug: string, title: string) => {
      const created = await listing.create(slug, title)
      if (!follows && created) choose(created, null)
    },
    [listing, follows, choose],
  )

  useEffect(() => onlyRealInput(window, () => say(copy.onlyUser)), [copy, say])

  const reconnect = () => {
    setState({ kind: 'connecting' })
    void connect(tools.connect)
  }

  useEffect(() => void connect(tools.connect), [connect, tools.connect])

  useEffect(() => {
    const go = (next: Opening, asked: string | null) => {
      setFrame(null)
      const project = follows ? targeted.current : (next.project ?? targeted.current)
      if (project !== targeted.current || next.view) open(project, next.view)
      if (!follows) return
      if (asked) setOffer(asked)
      void listing.refresh().catch(() => {})
    }
    const stopResult = host.onResult((result) => {
      const next = openingOf(result)
      go(next, next.wanted)
    })
    const stopNavigate = host.onNavigate((url) => {
      const next = openingOf({ path: url })
      go(next, next.project)
    })
    return () => {
      stopResult()
      stopNavigate()
    }
  }, [host, open, follows, listing])

  const path = target ? workbenchPath(target.project, shownView) : '/'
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
        key={target.project ?? ''}
        client={client}
        bridge={bridge}
        listing={listing}
        listed={listed}
        target={target}
        sidebar={sidebar}
        dark={dark}
        onAway={leave}
        onOpen={choose}
        onCreate={create}
        onView={onView}
        onNote={say}
        menu={menu}
      />
    )

  return (
    <div
      className="flex h-full flex-col bg-background text-foreground"
      style={{ paddingBottom: room.height } satisfies CSSProperties}
    >
      {notes}
      {follows && ready && offer && offer !== bound.project && nameOf(offer) ? (
        <div className="flex flex-wrap items-center gap-2 border-b bg-info/8 px-4 py-1.5 text-sm" role="status">
          <span className="min-w-0 flex-1 basis-40 wrap-break-word">
            {copy.offer(nameOf(offer), nameOf(bound.project))}
          </span>
          <Button size="xs" onClick={() => choose(offer, null)}>
            {copy.switch}
          </Button>
          <Button size="xs" variant="ghost" onClick={() => setOffer(null)}>
            {copy.stay}
          </Button>
        </div>
      ) : null}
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
