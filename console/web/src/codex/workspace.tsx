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
import { FolderX, KeyRound, X } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  PANEL_SCOPES,
  PANEL_VIEWS,
  type PanelData,
  type PanelProject,
  type PanelScope,
  type PanelView,
} from '../../../shared/codex-panel'
import { codexPageCopy } from '../copy/codex/page'
import { Whole } from './area'
import { AssetsPane, type PickFor } from './assets'
import { type Away, type PanelClient, reasonOf, WorkbenchAway } from './data'
import type { Listed, Listing } from './listing'
import { keepPlace, SIDEBAR_PLACE } from './memory'
import { RendersPane } from './renders'
import { PanelScopeProvider } from './scope'
import { contextOf, labelOf, refreshed, replaced, type Selected, toggled } from './selection'
import { StoryboardPane } from './storyboard'
import { TimelinePane } from './timeline'

const LIST_POLL_MS = 15_000
const NO_ACCESS = 'none'

const gainsOf = ({ gains }: Listed, project: string) => gains[project] ?? 0

export interface Target {
  project: string
  view: PanelView
  at: number
}

export function Workspace({
  client,
  listing,
  listed,
  target,
  sidebar,
  onAway,
  onProject,
  menu,
}: {
  client: PanelClient
  listing: Listing
  listed: Listed
  target: Target
  sidebar: boolean
  onAway: (away: Away) => void
  onProject: (project: string) => void
  menu: ReactNode
}) {
  const copy = useCopy(codexPageCopy)
  const [view, setView] = useState<PanelView>(target.view)
  const grants = listed.grants && !sidebar
  const [selected, setSelected] = useState<readonly Selected[]>([])
  const [message, setMessage] = useState<{ text: string; gains: number | null } | null>(null)
  const [asking, setAsking] = useState<{ thread: string | null } | null>(null)
  const [pickFor, setPickFor] = useState<PickFor | null>(null)
  const project = listed.projects.find(({ id }) => id === target.project) ?? null
  const quoted = useRef(false)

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

  useEffect(() => {
    setView(target.view)
    setPickFor(null)
  }, [target])

  useEffect(() => {
    keepPlace(sidebar ? SIDEBAR_PLACE : listed.thread, { project: target.project, view })
  }, [sidebar, listed.thread, target.project, view])

  const onThread = useCallback((next: string | null) => void reading(() => listing.see(next)), [reading, listing])

  const name = project?.name ?? ''
  const id = target.project
  useEffect(() => {
    if (!selected.length && !quoted.current) return
    quoted.current = selected.length > 0
    client.host
      .setModelContext(contextOf({ id, name }, selected))
      .catch((problem) => say(copy.selection.failed(reasonOf(problem))))
  }, [client, id, name, selected, copy, say])

  useEffect(() => {
    const stop = client.host.onContext((context) => {
      if (!('openai/modelContext' in context) || context['openai/modelContext'] !== null) return
      quoted.current = false
      setSelected([])
      void list()
    })
    return () => void stop()
  }, [client, list])

  useEffect(
    () => () => {
      void client.host.setModelContext([]).catch(() => {})
    },
    [client],
  )

  const toggle = useCallback((item: Selected) => setSelected((items) => toggled(items, item)), [])
  const update = useCallback((item: Selected) => setSelected((items) => replaced(items, item)), [])
  const onData = useCallback((from: PanelView, data: PanelData['data']) => {
    setSelected((items) => {
      if (!items.length) return items
      const next = refreshed(items, from, data)
      return JSON.stringify(next) === JSON.stringify(items) ? items : next
    })
  }, [])

  const setAccess = useCallback(
    async (scope: PanelScope | null, library: boolean) => {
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
  const shown = message && (message.gains === null || message.gains === gainsOf(listed, id)) ? message.text : null

  const scope = useMemo(
    () =>
      project && {
        client,
        project,
        selected,
        toggle,
        update,
        say,
        onAway,
        onThread,
      },
    [client, project, selected, toggle, update, say, onAway, onThread],
  )

  return (
    <div className="@container flex min-h-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
        <ChoiceSelect
          label={copy.project}
          className="min-w-24 max-w-64 flex-1"
          value={project ? id : NO_ACCESS}
          choices={[
            ...(project ? [] : [{ value: NO_ACCESS, label: copy.chooseProject, disabled: true }]),
            ...listed.projects.map((entry) => ({ value: entry.id, label: entry.name })),
          ]}
          onChange={onProject}
        />
        {project && grants ? <AccessMenu project={project} onChange={setAccess} /> : null}
        <SegmentedChoice
          label={copy.views}
          className="order-last w-full @2xl:order-none @2xl:ms-auto @2xl:w-auto"
          value={view}
          options={PANEL_VIEWS.map((value) => ({ value, label: copy[value], testId: `view-${value}` }))}
          onChange={(next) => {
            setView(next)
            setPickFor(null)
          }}
        />
        <span className="ms-auto @2xl:ms-0">{menu}</span>
      </header>
      {selected.length ? (
        <div className="flex items-center gap-2 border-b bg-accent/50 px-4 py-1 text-sm" data-testid="selection">
          <span className="min-w-0 flex-1 truncate">
            {copy.selection.quoted} <span className="text-muted-foreground">{selected.map(labelOf).join(' · ')}</span>
          </span>
          <Button size="xs" variant="ghost" onClick={() => setSelected([])}>
            {copy.selection.clear}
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
      <main className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {!scope ? (
          <Whole icon={<FolderX />} title={copy.gone} description={copy.goneDesc} status />
        ) : (
          <PanelScopeProvider value={scope}>
            {view === 'storyboard' ? (
              <StoryboardPane
                onData={onData}
                onPick={(panel, number) => {
                  setPickFor({ id: panel.id, label: copy.selection.panel(number, panel.name) })
                  setView('assets')
                }}
              />
            ) : view === 'assets' ? (
              <AssetsPane
                pickFor={pickFor}
                onPicked={() => {
                  setPickFor(null)
                  setView('storyboard')
                }}
              />
            ) : view === 'timeline' ? (
              <TimelinePane onData={onData} />
            ) : (
              <RendersPane />
            )}
          </PanelScopeProvider>
        )}
      </main>
    </div>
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
            className="max-w-32 @2xl:max-w-none"
            aria-label={copy.label}
            data-testid="access"
          />
        }
      >
        <KeyRound />
        <span className="truncate">{copy[access?.scope ?? NO_ACCESS]}</span>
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
