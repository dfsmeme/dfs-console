import type { ComposeRef, ViewOpenRequest } from '@dfs/contracts'
import { ChoiceSelect } from '@dfs/ui/components/choice-select'
import { SegmentedChoice } from '@dfs/ui/components/segmented-choice'
import { Button } from '@dfs/ui/components/ui/button'
import {
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from '@dfs/ui/components/ui/menu'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { FolderOpen, FolderPlus, FolderX, KeyRound, MessageSquareQuote, X } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type PageActionItem, PageActions } from '@/components/shell/page-actions'
import {
  PANEL_DATA_VIEWS,
  PANEL_SCOPES,
  PANEL_TOOLS,
  type PagePlugin,
  type PageRef,
  type PanelBinding,
  type PanelProject,
  type PanelScope,
  type PanelView,
  type TimelineView,
} from '../../../shared/codex-panel'
import { codexPageCopy } from '../copy/codex/page'
import { Whole } from './area'
import type { PluginBridge } from './bridge'
import { type Away, type PanelClient, reasonOf, WorkbenchAway } from './data'
import type { Listed, Listing } from './listing'
import { keepPlace, SIDEBAR_PLACE } from './memory'
import { NewProject } from './new-project'
import { PluginView, type ViewDelivery } from './plugin-view'
import { RendersPane } from './renders'
import { PanelScopeProvider } from './scope'
import {
  added,
  checked,
  contextOf,
  currentBeside,
  labelOf,
  refreshed,
  refsOf,
  SELECTION_LIMIT,
  type Selected,
  toggled,
} from './selection'
import { TimelinePane } from './timeline'
import { NAV, navOf, needsProject, pageOf, pageUrl, wantedOf } from './views'

const LIST_POLL_MS = 5000
const REFS_POLL_MS = 5000
const PICK_SETTLE_MS = 150
const NO_ACCESS = 'none'
const NO_PROJECT = 'no-project'
const NEW_PROJECT = 'new-project'
const GONE = 'gone'
const NOTHING: readonly Selected[] = []

const gainsOf = ({ gains }: Listed, project: string) => gains[project] ?? 0

export interface Target {
  project: string | null
  view: PanelView
  params: Readonly<Record<string, string>>
  at: number
}

export function Workspace({
  client,
  bridge,
  listing,
  listed,
  target,
  sidebar,
  dark,
  onAway,
  onOpen,
  onCreate,
  onView,
  onNote,
  menu,
}: {
  client: PanelClient
  bridge: PluginBridge
  listing: Listing
  listed: Listed
  target: Target
  sidebar: boolean
  dark: boolean
  onAway: (away: Away) => void
  onOpen: (project: string | null, view: PanelView, params?: Readonly<Record<string, string>>) => void
  onCreate: (slug: string, title: string) => Promise<void>
  onView: (view: PanelView) => void
  onNote: (text: string) => void
  menu: ReactNode
}) {
  const copy = useCopy(codexPageCopy)
  const [view, setView] = useState<PanelView>(target.view)
  const grants = listed.grants && !sidebar
  const [selected, setSelected] = useState<readonly Selected[]>(NOTHING)
  const [message, setMessage] = useState<{ text: string; gains: number | null } | null>(null)
  const [asking, setAsking] = useState<{ thread: string | null } | null>(null)
  const [visited, setVisited] = useState<Partial<Record<PagePlugin, { url: string; delivery: ViewDelivery | null }>>>(
    {},
  )
  const [actions, setActions] = useState<Partial<Record<PagePlugin, PageActionItem[]>>>({})
  const [creating, setCreating] = useState(false)
  const project = listed.projects.find(({ id }) => id === target.project) ?? null
  const [picked, setPicked] = useState<Partial<Record<PanelView, readonly Selected[]>>>({})
  const [timelineFresh, setTimelineFresh] = useState(false)
  const [timelineOpened, setTimelineOpened] = useState(false)
  const current = (view === 'timeline' && !timelineFresh ? null : picked[view]) ?? NOTHING
  const sent = useRef(false)
  const clearing = useRef(0)

  const say = useCallback((text: string | null) => setMessage(text === null ? null : { text, gains: null }), [])

  const reading = useCallback(
    async (read: () => Promise<void>) => {
      try {
        await read()
      } catch (problem) {
        if (problem instanceof WorkbenchAway) onAway(problem.workbench)
      }
    },
    [onAway],
  )
  const list = useCallback(() => reading(() => listing.refresh()), [reading, listing])

  useEffect(() => {
    void list()
    const timer = setInterval(() => {
      if (document.visibilityState !== 'hidden') void list()
    }, LIST_POLL_MS)
    return () => clearInterval(timer)
  }, [list])

  const id = target.project
  const show = useCallback(
    (next: PanelView, params: Readonly<Record<string, string>> = {}, at = 0) => {
      setView(next)
      onView(next)
      if (next === 'timeline') setTimelineOpened(true)
      const page = pageOf(next)
      if (!page || (needsProject(page) && !id)) return
      const delivery = Object.keys(params).length ? { params, at } : null
      setVisited((known) => {
        const now = known[page]
        if (!now) return { ...known, [page]: { url: pageUrl(page, id, params), delivery } }
        return delivery ? { ...known, [page]: { ...now, delivery } } : known
      })
    },
    [id, onView],
  )
  useEffect(() => show(target.view, target.params, target.at), [show, target])

  useEffect(() => {
    keepPlace(sidebar ? SIDEBAR_PLACE : listed.own ? listed.thread : null, { project: id, view })
  }, [sidebar, listed.own, listed.thread, id, view])

  const onThread = useCallback((next: string | null) => void reading(() => listing.see(next)), [reading, listing])

  const name = project?.name ?? ''
  useEffect(() => {
    const blocks = contextOf({ project: id === null ? null : { id, name }, view, quoted: selected, current })
    if (!blocks.length && !sent.current) return
    sent.current = blocks.length > 0
    if (!blocks.length) clearing.current++
    client.host
      .setModelContext(blocks)
      .catch((problem) => say(copy.selection.failed(reasonOf(problem))))
      .finally(() => {
        if (!blocks.length) clearing.current--
      })
  }, [client, id, name, view, selected, current, copy, say])

  const forget = useCallback(() => {
    setSelected(NOTHING)
    setPicked({})
  }, [])
  useEffect(() => {
    const stop = client.host.onContext((context) => {
      if (!('openai/modelContext' in context) || context['openai/modelContext'] !== null) return
      if (!sent.current || clearing.current) return
      sent.current = false
      forget()
      void list()
    })
    return () => void stop()
  }, [client, list, forget])

  const allowed = Boolean(project?.access)
  const wasAllowed = useRef(allowed)
  useEffect(() => {
    if (wasAllowed.current && !allowed) forget()
    wasAllowed.current = allowed
  }, [allowed, forget])

  useEffect(
    () => () => {
      void client.host.setModelContext([]).catch(() => {})
    },
    [client],
  )

  const toggle = useCallback((item: Selected) => setSelected((items) => toggled(items, item)), [])
  const settle = useCallback((next: (items: readonly Selected[]) => readonly Selected[]) => {
    const settled = (items: readonly Selected[]) => {
      const now = next(items)
      return JSON.stringify(now) === JSON.stringify(items) ? items : now
    }
    setSelected(settled)
    setPicked((known) => {
      const entries = (Object.entries(known) as [PanelView, readonly Selected[]][]).map(
        ([view, items]) => [view, settled(items)] as const,
      )
      return entries.every(([view, items]) => known[view] === items) ? known : Object.fromEntries(entries)
    })
  }, [])
  const onData = useCallback((data: TimelineView) => settle((items) => refreshed(items, data)), [settle])

  const readRefs = useCallback(
    async (refs: readonly ComposeRef[]) =>
      (await client.call<{ refs: PageRef[] }>(PANEL_TOOLS.refs, { project: id, refs })).refs,
    [client, id],
  )
  const quote = useCallback(
    async (refs: readonly ComposeRef[]) => {
      const found = await readRefs(refs.slice(-SELECTION_LIMIT))
      if (!found.length) throw new Error(copy.selection.gone)
      setSelected((items) => added(items, found))
    },
    [readRefs, copy],
  )
  const picks = useRef(new Map<PanelView, ReturnType<typeof setTimeout>>())
  const place = useCallback(
    (from: PanelView, items: readonly Selected[]) =>
      setPicked((known) => (!items.length && !known[from]?.length ? known : { ...known, [from]: items })),
    [],
  )
  const pickFrom = useCallback(
    (from: PagePlugin, refs: readonly ComposeRef[]) => {
      clearTimeout(picks.current.get(from))
      const turn = setTimeout(() => {
        if (!refs.length) return place(from, NOTHING)
        void reading(async () => {
          const found = await readRefs(refs.slice(-SELECTION_LIMIT))
          if (picks.current.get(from) === turn) place(from, added(NOTHING, found))
        })
      }, PICK_SETTLE_MS)
      picks.current.set(from, turn)
    },
    [readRefs, reading, place],
  )
  useEffect(() => {
    const timers = picks.current
    return () => {
      for (const timer of timers.values()) clearTimeout(timer)
      timers.clear()
    }
  }, [])
  const choose = useCallback((item: Selected | null) => place('timeline', item ? [item] : NOTHING), [place])
  const asked = JSON.stringify(refsOf([...selected, ...currentBeside(selected, current)]))
  useEffect(() => {
    const refs = JSON.parse(asked) as ComposeRef[]
    if (!refs.length) return
    let current = true
    const timer = setInterval(() => {
      if (document.visibilityState === 'hidden') return
      void reading(async () => {
        const found = await readRefs(refs)
        if (current) settle((items) => checked(items, refs, found))
      })
    }, REFS_POLL_MS)
    return () => {
      current = false
      clearInterval(timer)
    }
  }, [asked, readRefs, reading, settle])

  const openFrom = (request: ViewOpenRequest['params']) => {
    const wanted = wantedOf(request)
    if (!wanted) return copy.onlyFull
    if (wanted.project && wanted.project !== id) onOpen(wanted.project, wanted.view, wanted.params)
    else show(wanted.view, wanted.params, Date.now())
    return null
  }
  const failed = (problem: unknown) => {
    if (problem instanceof WorkbenchAway) onAway(problem.workbench)
  }

  const setAccess = useCallback(
    async (scope: PanelScope | null, library: boolean) => {
      if (id === null) return
      const from = listing.thread
      setMessage(null)
      setAsking(scope && { thread: from })
      try {
        await listing.change(id, scope, library)
      } catch (problem) {
        if (from === listing.thread) {
          await list()
          setMessage({ text: copy.access.failed(reasonOf(problem)), gains: gainsOf(listing.now(), id) })
        }
      }
      setAsking((now) => (now?.thread === from ? null : now))
    },
    [listing, list, id, copy],
  )
  const shown = message && (message.gains === null || message.gains === gainsOf(listed, id ?? '')) ? message.text : null

  const scope = useMemo(
    () =>
      project && {
        client,
        project,
        selected,
        toggle,
        choose,
        say,
        onAway,
        onThread,
      },
    [client, project, selected, toggle, choose, say, onAway, onThread],
  )

  const labels = selected.map(labelOf).reverse().join(' · ')

  const page = pageOf(view)
  const missing = id !== null && !project
  const waiting = !creating && needsProject(view) && id === null

  return (
    <div className="@container flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-b px-3 py-2">
        <SegmentedChoice
          label={copy.views}
          className="w-full @3xl:w-auto [&>[role=radio]]:grow @max-md:[&>[role=radio]]:px-0.5 @max-xs:[&>[role=radio]]:text-xs"
          value={navOf(view)}
          options={NAV.map((value) => ({ value, label: copy[value], testId: `view-${value}` }))}
          onChange={(next) => {
            setCreating(false)
            show(next === 'editor' ? 'timeline' : next)
          }}
        />
        <ChoiceSelect
          label={project ? `${copy.project} · ${name}` : copy.project}
          className="max-w-sm flex-1 font-medium"
          value={missing ? GONE : (id ?? NO_PROJECT)}
          choices={[
            ...(missing ? [{ value: GONE, label: copy.gone, disabled: true }] : []),
            { value: NO_PROJECT, label: id === null ? copy.chooseProject : copy.noProject },
            ...listed.projects.map((entry) => ({ value: entry.id, label: entry.name })),
            { value: NEW_PROJECT, label: copy.newProject },
          ]}
          onChange={(next) => {
            setCreating(next === NEW_PROJECT)
            if (next !== NEW_PROJECT) onOpen(next === NO_PROJECT ? null : next, view)
          }}
        />
        {project && grants ? (
          listed.own ? (
            <AccessMenu project={project} onChange={setAccess} />
          ) : (
            <span className="shrink-0 text-muted-foreground text-xs" title={copy.access.draftWhy} data-testid="access">
              {copy.access.draft}
            </span>
          )
        ) : null}
        <span className="ms-auto flex shrink-0 items-center gap-1.5">
          {page && !missing && !waiting ? <PageActions actions={actions[page] ?? []} /> : null}
          {menu}
        </span>
      </header>
      {selected.length ? (
        <div className="flex items-center gap-2 border-b bg-info/8 px-4 py-1 text-sm" data-testid="selection">
          <MessageSquareQuote className="size-4 shrink-0 text-info-foreground" aria-hidden />
          <span className="min-w-0 flex-1 truncate" role="status" title={labels}>
            <span className="sr-only">{copy.selection.quoted} </span>
            {selected.length > 1 ? `${copy.selection.several(selected.length)} · ` : null}
            {labels}
          </span>
          <Button size="xs" variant="ghost" title={copy.selection.clear} onClick={() => setSelected(NOTHING)}>
            {copy.selection.clearAll}
          </Button>
        </div>
      ) : null}
      {asking && asking.thread === listed.thread ? (
        <p className="border-b bg-accent/50 px-4 py-1 text-sm" role="status">
          {copy.access.asking}
        </p>
      ) : null}
      {shown ? (
        <div
          className="flex items-center gap-2 border-b bg-destructive/8 px-4 py-1 text-destructive-foreground text-sm"
          role="alert"
        >
          <span className="min-w-0 flex-1 wrap-break-word">{shown}</span>
          <Button size="icon-xs" variant="ghost" aria-label={copy.close} onClick={() => setMessage(null)}>
            <X />
          </Button>
        </div>
      ) : null}
      <main className="flex min-h-0 flex-1 flex-col">
        {creating ? (
          <NewProject onCreate={onCreate} onCancel={() => setCreating(false)} />
        ) : missing ? (
          <Whole icon={<FolderX />} title={copy.gone} description={copy.goneDesc} status />
        ) : waiting ? (
          <ProjectPicker
            projects={listed.projects}
            bound={sidebar ? null : listed.bound}
            view={copy[navOf(view)]}
            onChoose={(next) => onOpen(next, view)}
            onNew={() => setCreating(true)}
          />
        ) : null}
        {missing || creating
          ? null
          : NAV.map((plugin) => {
              const opened = plugin === 'editor' ? undefined : visited[plugin]
              return plugin !== 'editor' && opened ? (
                <PluginView
                  key={plugin}
                  plugin={plugin}
                  bridge={bridge}
                  url={opened.url}
                  delivery={opened.delivery}
                  shown={plugin === page}
                  dark={dark}
                  onRefs={quote}
                  onSelected={(refs) => pickFrom(plugin, refs)}
                  onOpen={openFrom}
                  onActions={(items) => setActions((known) => ({ ...known, [plugin]: items }))}
                  onBlocked={() => onNote(copy.onlyUser)}
                  onError={failed}
                  onLink={(url) => void client.host.rpc('ui/open-link', { url }).catch((error) => say(reasonOf(error)))}
                  onRefuse={() => onNote(copy.noDownload)}
                />
              ) : null
            })}
        {scope && !creating && (!page || timelineOpened) ? (
          <PanelScopeProvider value={scope}>
            <div className={cn('flex px-4 pt-3', page && 'hidden')}>
              <SegmentedChoice
                label={copy.editor}
                value={view === 'renders' ? 'renders' : 'timeline'}
                options={PANEL_DATA_VIEWS.map((value) => ({ value, label: copy[value], testId: `editor-${value}` }))}
                onChange={(next) => show(next)}
              />
            </div>
            {timelineOpened ? (
              <div className={cn('flex min-h-0 flex-1 flex-col overflow-y-auto', view !== 'timeline' && 'hidden')}>
                <TimelinePane shown={view === 'timeline'} onData={onData} onFresh={setTimelineFresh} />
              </div>
            ) : null}
            {view === 'renders' ? (
              <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
                <RendersPane />
              </div>
            ) : null}
          </PanelScopeProvider>
        ) : null}
      </main>
    </div>
  )
}

function ProjectPicker({
  projects,
  bound,
  view,
  onChoose,
  onNew,
}: {
  projects: readonly PanelProject[]
  bound: PanelBinding | null
  view: string
  onChoose: (project: string) => void
  onNew: () => void
}) {
  const copy = useCopy(codexPageCopy)
  const near = projects.filter(({ id }) => bound?.near.includes(id))
  const rest = projects.filter((project) => !near.includes(project))
  const create = (
    <Button size="lg" variant={projects.length ? 'ghost' : 'default'} onClick={onNew} data-testid="new-project">
      <FolderPlus />
      {copy.newProject}
    </Button>
  )
  if (!projects.length)
    return (
      <Whole icon={<FolderOpen />} title={copy.noProjects} description={copy.noProjectsDesc}>
        {create}
      </Whole>
    )
  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-y-auto" data-testid="project-picker">
      <h2 className="px-4 pt-4 pb-1 text-muted-foreground text-sm">
        {bound?.origin === 'gone' ? copy.chosenGone : near.length ? copy.nearProjects : copy.needProject(view)}
      </h2>
      {near.length ? <ProjectList projects={near} onChoose={onChoose} /> : null}
      {near.length && rest.length ? (
        <h3 className="px-4 pt-2 pb-1 text-muted-foreground text-sm">{copy.otherProjects}</h3>
      ) : null}
      <ProjectList projects={rest} onChoose={onChoose} />
      <div className="px-2 pb-4">{create}</div>
    </section>
  )
}

function ProjectList({
  projects,
  onChoose,
}: {
  projects: readonly PanelProject[]
  onChoose: (project: string) => void
}) {
  return (
    <ul className="grid w-full max-w-[75rem] grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-x-4 p-2">
      {projects.map((project) => (
        <li key={project.id}>
          <Button
            variant="ghost"
            size="lg"
            className="h-auto min-h-11 w-full justify-start whitespace-normal px-2 py-2 text-start"
            data-testid="project"
            onClick={() => onChoose(project.id)}
          >
            <FolderOpen />
            <span className="min-w-0 wrap-anywhere">{project.name}</span>
          </Button>
        </li>
      ))}
    </ul>
  )
}

function AccessMenu({
  project,
  onChange,
}: {
  project: PanelProject
  onChange: (scope: PanelScope | null, library: boolean) => Promise<void>
}) {
  const { access: copy } = useCopy(codexPageCopy)
  const { access } = project
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            size="sm"
            variant={access ? 'outline' : 'secondary'}
            className="shrink-0"
            aria-label={`${copy.label} · ${copy[access?.scope ?? NO_ACCESS]}`}
            data-testid="access"
          />
        }
      >
        <KeyRound className="@max-sm:hidden" />
        {copy[access?.scope ?? NO_ACCESS]}
      </MenuTrigger>
      <MenuPopup align="start">
        <MenuGroup>
          <MenuGroupLabel>{copy.scope}</MenuGroupLabel>
          <MenuRadioGroup
            value={access?.scope ?? NO_ACCESS}
            onValueChange={(next: string) =>
              void onChange(PANEL_SCOPES.find((scope) => scope === next) ?? null, access?.library ?? false)
            }
          >
            {[NO_ACCESS, ...PANEL_SCOPES].map((value) => (
              <MenuRadioItem key={value} value={value} closeOnClick>
                {copy[value as typeof NO_ACCESS | PanelScope]}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuGroup>
        {access ? (
          <>
            <MenuSeparator />
            <MenuCheckboxItem
              checked={access.library}
              onCheckedChange={(library: boolean) => void onChange(access.scope, library)}
            >
              {copy.library}
            </MenuCheckboxItem>
          </>
        ) : null}
      </MenuPopup>
    </Menu>
  )
}
