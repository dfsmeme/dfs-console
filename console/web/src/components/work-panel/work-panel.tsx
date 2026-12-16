import { copyOf, localized } from '@dfs/contracts'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@dfs/ui/components/ui/empty'
import { Menu, MenuGroup, MenuGroupLabel, MenuItem, MenuPopup, MenuTrigger } from '@dfs/ui/components/ui/menu'
import { ScrollAreaPrimitive } from '@dfs/ui/components/ui/scroll-area'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { cn } from '@dfs/ui/lib/utils'
import {
  AppWindow,
  ArrowRightToLine,
  CheckIcon,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  ExternalLink,
  Link2,
  ListX,
  type LucideIcon,
  Maximize2,
  Minimize2,
  PanelLeftClose,
  Plus,
  SquareDashed,
  X,
} from 'lucide-react'
import {
  type CSSProperties,
  Fragment,
  type KeyboardEvent,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { EmptyArea, FailureArea, LoadingArea } from '@/components/empty-area'
import {
  copyWithToast,
  ItemMenu,
  ItemMenuGroups,
  type ItemMenuState,
  ItemMenuTitle,
  MENU_ROW_CLASS,
  useItemMenu,
} from '@/components/item-menu'
import { pluginIcon } from '@/components/plugin-icon'
import { PluginPane, ViewBar } from '@/components/plugin-pane'
import { ACTIVITY_LABELS, type ChatActivity } from '@/components/shell/chat-panel'
import { useShell } from '@/components/shell/shell-context'
import {
  type PageWindow,
  TAB_MENU_ATTR,
  type TabMenuAction,
  tabMenuModel,
  windowPagePath,
  windowPath,
} from '@/lib/tab-menu'
import {
  fitTabCap,
  overflows,
  revealDelta,
  TAB_EDGE_SOLID,
  TAB_OVERFLOW_TOLERANCE,
  TAB_PAGE_SHARE,
  TAB_SETTLE_MS,
  type TabBox,
  type TabEdges,
  tabEdgeMask,
  tabEdges,
  tabWindow,
  wheelToScroll,
} from '@/lib/tab-strip'
import { viewQuery } from '@/lib/view-open'
import {
  canCloseTab,
  isViewTab,
  NEW_TAB,
  type PanelState,
  tabDetail,
  tabIcon,
  tabKeyTitle,
  tabRefOf,
  type ViewDelivery,
  windowParams,
} from '@/lib/work-panel'
import { CONSOLE_MCP_NAME } from '../../../../shared/api'
import { CLIMB_WINDOW } from '../../../../shared/climbs'
import { FILE_WINDOW, FILES_WINDOW } from '../../../../shared/project-files'
import { workPanelCopy } from '../../copy/components/work-panel/work-panel'
import { useCopy } from '../../lib/language'
import { TabName } from './tab-name'
import { viewOfTab, type WorkPanelApi, type WorkView } from './use-work-panel'
import { type WindowBar, WindowBarContext } from './view-insets'

export const NEW_TAB_LABEL = (): string => copyOf(workPanelCopy).newTab
const NEW_TAB_BAR = { name: (): string => copyOf(workPanelCopy).openWindow, icon: <SquareDashed /> }

export function tabLabel(key: string, views: readonly WorkView[] | null, state: PanelState | null = null) {
  if (!isViewTab(key)) return NEW_TAB_LABEL()
  const title = state?.labels?.[key]?.title
  if (title) return title
  const ref = tabRefOf(key)
  if (ref?.key) {
    const view = views?.find((candidate) => candidate.key === ref.window)
    return view?.keyTitle?.(ref.key) ?? tabKeyTitle(ref.key)
  }
  return views?.find((view) => view.key === key)?.name ?? key
}

function tabIconName(key: string, views: readonly WorkView[] | null, state: PanelState | null) {
  const window = views?.find((view) => view.key === tabRefOf(key)?.window)
  return tabIcon(key, state, window)
}

function domKey(key: string) {
  const ref = tabRefOf(key)
  if (!ref?.key) return key.replace(/[^A-Za-z0-9_-]/g, '_')
  let hash = 2166136261
  for (const char of ref.key) hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 16777619)
  return `${ref.window.replace(/[^A-Za-z0-9_-]/g, '_')}-${(hash >>> 0).toString(36)}`
}

function tabId(owner: string, key: string) {
  return `work-tab-${owner}-${domKey(key)}`
}

function slotId(owner: string, key: string) {
  return `work-view-${owner}-${domKey(key)}`
}

function TabChip({
  owner,
  tab,
  label,
  icon,
  active,
  closable,
  onSelect,
  onClose,
  onKeyDown,
}: {
  owner: string
  tab: string
  label: string
  icon: ReactNode
  active: boolean
  closable: boolean
  onSelect: () => void
  onClose: () => void
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void
}) {
  const tx = useCopy(workPanelCopy)

  return (
    <div
      data-work-tab={tab}
      data-active={active}
      {...{ [TAB_MENU_ATTR]: tab }}
      className={cn(
        'group/tab relative flex h-8 shrink-0 items-center rounded-md data-[menu-open=true]:bg-accent/50',
        MENU_ROW_CLASS,
      )}
    >
      <button
        type="button"
        role="tab"
        id={tabId(owner, tab)}
        aria-selected={active}
        aria-controls={slotId(owner, tab)}
        tabIndex={active ? 0 : -1}
        title={label}
        onClick={onSelect}
        onMouseDown={(event) => {
          if (event.button === 1) event.preventDefault()
        }}
        onAuxClick={(event) => {
          if (event.button === 1 && closable) onClose()
        }}
        onKeyDown={onKeyDown}
        className={cn(
          'flex h-full min-w-14 justify-center items-center gap-1.5 rounded-lg ps-2.5 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
          closable && active ? 'pe-7' : 'pe-2',
          active
            ? 'bg-foreground font-semibold text-background'
            : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground',
        )}
      >
        {icon}
        <TabName
          label={label}
          data-tab-part
          data-tab-name
          className={cn(
            'min-w-0 max-w-[min(11rem,var(--tab-cap,11rem))]',
            closable && !active && 'group-hover/tab:[mask-image:linear-gradient(to_left,transparent_16px,#000_30px)]',
          )}
        />
      </button>
      {closable ? (
        <button
          type="button"
          aria-label={tx.closeName(label)}
          title={tx.close}
          data-work-tab-close={tab}
          data-tab-part={active || undefined}
          tabIndex={active ? 0 : -1}
          onClick={onClose}
          className={cn(
            'absolute end-1 grid size-5 place-items-center rounded-sm text-muted-foreground outline-none transition-colors hover:bg-foreground/10 hover:text-foreground focus-visible:visible focus-visible:ring-2 focus-visible:ring-ring',
            active
              ? 'text-background hover:text-background hover:bg-background/20'
              : 'invisible group-hover/tab:visible',
          )}
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )
}

interface TabEntry {
  tab: string
  label: string
  detail: string | null
  Icon: LucideIcon
}

function tabEntries(state: PanelState, views: readonly WorkView[] | null): TabEntry[] {
  return state.tabs.map((tab) => {
    const label = localized(tabLabel(tab, views, state))
    return {
      tab,
      label,
      detail: tabDetail(tab, label),
      Icon: isViewTab(tab) ? pluginIcon(tabIconName(tab, views, state)) : SquareDashed,
    }
  })
}

function sameEdges(a: TabEdges, b: TabEdges) {
  return a.start === b.start && a.end === b.end
}

const TAB_CAP = '--tab-cap'

function tabElements(viewport: HTMLElement) {
  return [...viewport.querySelectorAll<HTMLElement>('[data-work-tab]')]
}

function tabBoxes(viewport: HTMLElement): TabBox[] {
  const origin = viewport.getBoundingClientRect().left - viewport.scrollLeft
  return tabElements(viewport).map((tab) => {
    const rect = tab.getBoundingClientRect()
    const parts = [...tab.querySelectorAll('[data-tab-part]')].map((part) => part.getBoundingClientRect())
    const start = parts.length ? Math.min(...parts.map((part) => part.left)) : rect.left
    const end = parts.length ? Math.max(...parts.map((part) => part.right)) : rect.right
    return { left: rect.left - origin, right: rect.right - origin, start: start - origin, end: end - origin }
  })
}

function availableWidth(room: HTMLElement, newTab: HTMLElement | null) {
  const gap = Number.parseFloat(getComputedStyle(room).columnGap) || 0
  return room.clientWidth - (newTab?.offsetWidth ?? 0) - gap
}

function onScreen(viewport: HTMLElement, tab: TabBox) {
  const left = viewport.scrollLeft
  const right = left + viewport.clientWidth
  const startArrow = left > TAB_OVERFLOW_TOLERANCE
  const endArrow = viewport.scrollWidth - right > TAB_OVERFLOW_TOLERANCE
  return tab.start >= left + (startArrow ? TAB_EDGE_SOLID : 0) && tab.end <= right - (endArrow ? TAB_EDGE_SOLID : 0)
}

interface StripParts {
  room: HTMLElement
  strip: HTMLElement
  viewport: HTMLElement
  newTab: HTMLElement | null
}

function placeTabs(parts: StripParts, active: string, reveal: boolean, behavior: ScrollBehavior) {
  const { room, strip, viewport, newTab } = parts
  const tabs = tabBoxes(viewport)
  const index = tabElements(viewport).findIndex((tab) => tab.dataset.workTab === active)
  const current = tabs[index]
  const keep = current && (reveal || onScreen(viewport, current)) ? index : null
  const found = tabWindow(tabs, availableWidth(room, newTab), viewport.scrollLeft, keep)
  if (!found) {
    strip.style.removeProperty('max-width')
    const element = tabElements(viewport)[index]
    if (!reveal || !element) return
    const delta = revealDelta(viewport.getBoundingClientRect(), element.getBoundingClientRect())
    if (delta) viewport.scrollLeft += delta
    return
  }
  strip.style.setProperty('max-width', `${found.width}px`)
  if (Math.abs(found.scroll - viewport.scrollLeft) >= 1) viewport.scrollTo({ left: found.scroll, behavior })
}

function useTabStrip(active: string, layout: string) {
  const roomRef = useRef<HTMLDivElement>(null)
  const stripRef = useRef<HTMLDivElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const newTabRef = useRef<HTMLButtonElement>(null)
  const [overflow, setOverflow] = useState(false)
  const [edges, setEdges] = useState<TabEdges>({ start: false, end: false })
  const activeRef = useRef(active)
  activeRef.current = active

  const parts = (): StripParts | null => {
    const room = roomRef.current
    const strip = stripRef.current
    const viewport = viewportRef.current
    return room && strip && viewport ? { room, strip, viewport, newTab: newTabRef.current } : null
  }
  const partsRef = useRef(parts)
  partsRef.current = parts
  const fitRef = useRef<(() => void) | null>(null)

  useLayoutEffect(() => {
    const found = partsRef.current()
    const list = listRef.current
    if (!found || !list) return
    const { room, strip, viewport } = found
    let settleTimer: ReturnType<typeof setTimeout> | undefined
    const fitTabs = () => {
      list.style.removeProperty(TAB_CAP)
      strip.style.removeProperty('max-width')
      const widths = tabElements(viewport).map((tab) => ({
        width: tab.getBoundingClientRect().width,
        name: tab.querySelector('[data-tab-name]')?.getBoundingClientRect().width ?? 0,
      }))
      const cap = fitTabCap(widths, availableWidth(room, newTabRef.current))
      if (cap !== null) list.style.setProperty(TAB_CAP, `${cap}px`)
    }
    const updateEdges = () => {
      const next = tabEdges(viewport.scrollLeft, viewport.scrollWidth, viewport.clientWidth)
      setEdges((current) => (sameEdges(current, next) ? current : next))
      const mask = tabEdgeMask(next) ?? ''
      viewport.style.setProperty('mask-image', mask)
      viewport.style.setProperty('-webkit-mask-image', mask)
    }
    const settle = () => {
      const current = partsRef.current()
      if (current && overflows(viewport.scrollWidth, viewport.clientWidth))
        placeTabs(current, activeRef.current, false, 'smooth')
    }
    const onScroll = () => {
      updateEdges()
      clearTimeout(settleTimer)
      settleTimer = setTimeout(settle, TAB_SETTLE_MS)
    }
    const update = () => {
      fitTabs()
      const spills = overflows(viewport.scrollWidth, viewport.clientWidth)
      setOverflow(spills)
      const current = partsRef.current()
      if (spills && current) placeTabs(current, activeRef.current, true, 'instant')
      updateEdges()
    }
    const onWheel = (event: WheelEvent) => {
      const delta = wheelToScroll(event, viewport.clientWidth)
      if (!delta) return
      const before = viewport.scrollLeft
      viewport.scrollLeft += delta
      if (viewport.scrollLeft !== before) event.preventDefault()
    }
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(update)
    })
    observer.observe(room)
    observer.observe(list)
    viewport.addEventListener('wheel', onWheel, { passive: false })
    viewport.addEventListener('scroll', onScroll, { passive: true })
    fitRef.current = update
    update()
    return () => {
      fitRef.current = null
      clearTimeout(settleTimer)
      cancelAnimationFrame(frame)
      observer.disconnect()
      viewport.removeEventListener('wheel', onWheel)
      viewport.removeEventListener('scroll', onScroll)
    }
  }, [])

  useLayoutEffect(() => {
    if (layout) fitRef.current?.()
  }, [layout])

  useLayoutEffect(() => {
    const found = partsRef.current()
    if (!found || !overflow) return
    placeTabs(found, active, true, 'instant')
  }, [active, overflow])

  const page = (direction: -1 | 1) => {
    const viewport = viewportRef.current
    if (!viewport) return
    viewport.scrollBy({ left: direction * viewport.clientWidth * TAB_PAGE_SHARE, behavior: 'smooth' })
  }

  return { roomRef, stripRef, viewportRef, listRef, newTabRef, overflow, edges, page }
}

function TabEdgeButton({ side, onClick }: { side: 'start' | 'end'; onClick: () => void }) {
  const tx = useCopy(workPanelCopy)

  const Icon = side === 'start' ? ChevronLeft : ChevronRight
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={side === 'start' ? tx.scrollLeftTabs : tx.scrollRightTabs}
      title={side === 'start' ? tx.scrollLeft : tx.scrollRight}
      data-tab-edge={side}
      onClick={onClick}
      className={cn(
        'absolute inset-y-2 z-1 flex w-6 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground',
        side === 'start' ? 'start-0.75' : 'end-0',
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />
    </button>
  )
}

function PathText({ path, className }: { path: string; className?: string }) {
  const parts = path.split('/')
  const segments = parts.map((part, index) => ({
    part,
    key: parts.slice(0, index + 1).join('/'),
    last: index === parts.length - 1,
  }))
  return (
    <span className={cn('[overflow-wrap:anywhere]', className)}>
      {segments.map(({ part, key, last }) => (
        <Fragment key={key}>
          {part}
          {last ? null : (
            <>
              /<wbr />
            </>
          )}
        </Fragment>
      ))}
    </span>
  )
}

function TabListMenu({
  entries,
  active,
  onSelect,
}: {
  entries: TabEntry[]
  active: string
  onSelect: (tab: string) => void
}) {
  const tx = useCopy(workPanelCopy)

  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={tx.allTabs}
            title={tx.allTabs}
            data-work-tab-list
            className="shrink-0 text-muted-foreground data-popup-open:bg-accent data-popup-open:text-foreground"
          />
        }
      >
        <Ellipsis />
      </MenuTrigger>
      <MenuPopup align="end" className="w-[min(22rem,calc(100vw-2rem))]">
        <MenuGroup>
          <MenuGroupLabel>
            {tx.openTabsPrefix}
            {entries.length}
            {tx.parenEnd}
          </MenuGroupLabel>
          {entries.map(({ tab, label, detail, Icon }) => {
            const selected = tab === active
            return (
              <MenuItem
                key={tab}
                data-work-tab-list-item={tab}
                aria-current={selected ? 'true' : undefined}
                onClick={() => onSelect(tab)}
                className={cn('items-start gap-2 py-1.5', selected && 'bg-accent')}
              >
                <Icon className="mt-0.5 size-4" aria-hidden="true" />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className={cn('[overflow-wrap:anywhere]', selected && 'font-medium')}>{label}</span>
                  {detail ? <PathText path={detail} className="font-mono text-muted-foreground text-xs" /> : null}
                </span>
                {selected ? <CheckIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /> : null}
              </MenuItem>
            )
          })}
        </MenuGroup>
      </MenuPopup>
    </Menu>
  )
}

function TabStrip({
  owner,
  panel,
  state,
  views,
}: {
  owner: string
  panel: WorkPanelApi
  state: PanelState
  views: readonly WorkView[] | null
}) {
  const tx = useCopy(workPanelCopy)

  const entries = tabEntries(state, views)
  const layout = [state.active, ...entries.map(({ tab, label }) => `${tab}\n${label}`)].join('\n\n')
  const { roomRef, stripRef, viewportRef, listRef, newTabRef, overflow, edges, page } = useTabStrip(
    state.active,
    layout,
  )

  const focusTab = (key: string) => {
    panel.select(key)
    requestAnimationFrame(() => document.getElementById(tabId(owner, key))?.focus({ preventScroll: true }))
  }
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = state.tabs.length - 1
    const target =
      event.key === 'ArrowRight'
        ? index === last
          ? 0
          : index + 1
        : event.key === 'ArrowLeft'
          ? index === 0
            ? last
            : index - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null
    const tab = target === null ? undefined : state.tabs[target]
    if (!tab) return
    event.preventDefault()
    focusTab(tab)
  }

  return (
    <>
      <div ref={roomRef} className="flex min-w-0 flex-1 items-center gap-1">
        <ScrollAreaPrimitive.Root
          ref={stripRef}
          className="relative min-w-0 flex-initial"
          data-work-tab-strip
          data-overflow={overflow || undefined}
        >
          <ScrollAreaPrimitive.Viewport ref={viewportRef} className="overscroll-x-contain outline-none">
            <ScrollAreaPrimitive.Content>
              <div
                ref={listRef}
                role="tablist"
                aria-label={tx.panelTabs}
                className="flex w-max items-center gap-0.5 py-2"
              >
                {entries.map(({ tab, label, Icon }, index) => (
                  <TabChip
                    key={tab}
                    owner={owner}
                    tab={tab}
                    label={label}
                    icon={
                      tabRefOf(tab)?.key ? <Icon data-tab-part className="size-4 shrink-0" aria-hidden="true" /> : null
                    }
                    active={tab === state.active}
                    closable={canCloseTab(state, tab)}
                    onSelect={() => panel.select(tab)}
                    onClose={() => panel.close(tab)}
                    onKeyDown={(event) => onKeyDown(event, index)}
                  />
                ))}
              </div>
            </ScrollAreaPrimitive.Content>
          </ScrollAreaPrimitive.Viewport>
          {edges.start ? <TabEdgeButton side="start" onClick={() => page(-1)} /> : null}
          {edges.end ? <TabEdgeButton side="end" onClick={() => page(1)} /> : null}
        </ScrollAreaPrimitive.Root>
        <Button
          ref={newTabRef}
          variant="ghost"
          size="icon-sm"
          aria-label={tx.newTabBtn}
          title={tx.newTabBtn}
          data-work-tab-new
          className="shrink-0 text-muted-foreground"
          onClick={panel.openNew}
        >
          <Plus />
        </Button>
      </div>
      <TabListMenu entries={entries} active={state.active} onSelect={panel.select} />
    </>
  )
}

function TabBar({
  owner,
  panel,
  views,
  activity,
  onSpace,
}: {
  onSpace: (bar: WindowBar) => void
  owner: string
  panel: WorkPanelApi
  views: readonly WorkView[] | null
  activity: ChatActivity
}) {
  const { wide } = useShell()
  const state = panel.state
  const row = useRef<HTMLDivElement>(null)
  const tools = useRef<HTMLDivElement>(null)
  const ready = !!state
  useLayoutEffect(() => {
    const outer = row.current,
      gap = tools.current
    if (!outer || !gap || !wide || !ready) {
      onSpace(undefined)
      return
    }
    const measure = () => {
      const rect = outer.getBoundingClientRect(),
        slot = gap.getBoundingClientRect()
      onSpace(
        slot.width >= 160
          ? { left: Math.ceil(slot.left - rect.left), right: Math.ceil(rect.right - slot.right), height: rect.height }
          : undefined,
      )
    }
    const observer = new ResizeObserver(measure)
    observer.observe(outer)
    observer.observe(gap)
    measure()
    return () => observer.disconnect()
  }, [wide, onSpace, ready])
  if (!state) return <div className="h-14 shrink-0" />
  return (
    <div
      ref={row}
      className="pointer-events-none relative z-10 flex h-12 shrink-0 items-center gap-1 px-2 sm:h-14 sm:px-3"
      data-work-tabs
    >
      <div className="pointer-events-auto flex min-w-0 flex-1 items-center gap-1 sm:max-w-[min(16.75rem,56%)] sm:basis-[min(16.75rem,56%)] sm:grow-0">
        <TabStrip owner={owner} panel={panel} state={state} views={views} />
      </div>
      {wide ? (
        <>
          <div className="min-w-0 flex-1" ref={tools} />
          <div className="pointer-events-auto flex shrink-0 items-center">
            <PanelModeControls activity={activity} />
          </div>
        </>
      ) : null}
    </div>
  )
}

function useQuietHover() {
  const [quiet, setQuiet] = useState(false)
  return {
    quiet,
    props: {
      'data-quiet': quiet || undefined,
      onPointerLeave: () => setQuiet(false),
    },
    hush: () => setQuiet(true),
  }
}

const QUIET_HOVER = 'data-quiet:hover:bg-transparent'

function RestoreLabel({ activity }: { activity: ChatActivity }) {
  const tx = useCopy(workPanelCopy)

  if (activity === 'waiting')
    return (
      <>
        <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-warning" data-testid="chat-activity" />
        {tx.waiting}
      </>
    )
  return (
    <>
      <Spinner className="size-3.5" data-testid="chat-activity" aria-hidden="true" />
      {tx.working}
    </>
  )
}

function PanelModeControls({ activity }: { activity: ChatActivity }) {
  const tx = useCopy(workPanelCopy)

  const { panelMode, setPanelMode } = useShell()
  const maximized = panelMode === 'maximized'
  const toggle = useQuietHover()
  const collapse = useQuietHover()
  const labeled = maximized && activity !== 'idle'
  return (
    <>
      <Button
        variant="ghost"
        size={labeled ? 'sm' : 'icon-sm'}
        aria-label={maximized ? tx.restoreShow(localized(ACTIVITY_LABELS[activity])) : tx.maximize}
        title={maximized ? tx.restore : tx.maximizeShort}
        aria-pressed={maximized}
        data-panel-maximize
        data-activity={maximized ? activity : undefined}
        {...toggle.props}
        className={cn(
          'shrink-0 text-muted-foreground',
          labeled &&
            (activity === 'waiting'
              ? 'bg-warning/8 text-warning-foreground hover:bg-warning/16 dark:bg-warning/16 dark:hover:bg-warning/24'
              : 'bg-accent text-foreground'),
          !labeled && QUIET_HOVER,
        )}
        onClick={() => {
          toggle.hush()
          setPanelMode(maximized ? 'split' : 'maximized')
        }}
      >
        {labeled ? <RestoreLabel activity={activity} /> : null}
        {maximized ? <Minimize2 /> : <Maximize2 />}
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={tx.hidePanel}
        title={tx.hidePanel}
        data-panel-collapse
        {...collapse.props}
        className={cn('shrink-0 text-muted-foreground', QUIET_HOVER)}
        onClick={() => {
          collapse.hush()
          setPanelMode('collapsed')
        }}
      >
        <PanelLeftClose />
      </Button>
    </>
  )
}

function NewTabPage({
  views,
  openKeys,
  onOpen,
}: {
  views: readonly WorkView[]
  openKeys: ReadonlySet<string>
  onOpen: (key: string) => void
}) {
  const tx = useCopy(workPanelCopy)

  const cards = views.filter((view) => view.newTab)
  return (
    <div className="flex h-full flex-col" data-new-tab-page>
      <ViewBar bar={{ ...NEW_TAB_BAR, name: NEW_TAB_BAR.name() }} />
      {cards.length ? (
        <WindowCards cards={cards} openKeys={openKeys} onOpen={onOpen} />
      ) : (
        <EmptyArea>
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <AppWindow />
              </EmptyMedia>
              <EmptyTitle className="font-semibold text-lg leading-7">{tx.noWindows}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        </EmptyArea>
      )}
    </div>
  )
}

function WindowCards({
  cards,
  openKeys,
  onOpen,
}: {
  cards: readonly WorkView[]
  openKeys: ReadonlySet<string>
  onOpen: (key: string) => void
}) {
  const tx = useCopy(workPanelCopy)

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="flex min-h-full flex-col items-center justify-center px-4 pt-10 pb-[18vh]">
        <ul
          aria-label={tx.openWindowBtn}
          className="grid w-full max-w-[calc(var(--new-tab-cards)*10.5rem-0.5rem)] grid-cols-[repeat(auto-fit,10rem)] justify-center gap-2"
          style={{ '--new-tab-cards': cards.length } as CSSProperties}
        >
          {cards.map((view) => {
            const Icon = pluginIcon(view.icon)
            const opened = openKeys.has(view.key)
            return (
              <li key={view.key} className="flex w-40">
                <button
                  type="button"
                  data-new-tab-card={view.key}
                  onClick={() => onOpen(view.key)}
                  className="group/card flex min-h-28 w-full cursor-pointer flex-col items-start gap-2 rounded-xl border border-input bg-card p-3 text-start shadow-xs/5 outline-none transition-[background-color,border-color,box-shadow] hover:border-ring/48 hover:bg-accent hover:shadow-sm focus-visible:ring-2 focus-visible:ring-ring dark:bg-input/32 dark:hover:border-ring/64 dark:hover:bg-input/64"
                >
                  <span className="flex h-6 w-full items-center justify-between gap-2">
                    <span className="grid size-6 place-items-center rounded-md bg-muted text-muted-foreground transition-colors group-hover/card:text-foreground dark:bg-input/48">
                      <Icon className="size-4" aria-hidden="true" />
                    </span>
                    {opened ? (
                      <Badge variant="outline" size="sm" className="text-muted-foreground">
                        {tx.opened}
                      </Badge>
                    ) : null}
                  </span>
                  <span className="font-medium text-foreground text-sm">{localized(view.name)}</span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}

const TAB_MENU_ICONS: Record<TabMenuAction, LucideIcon> = {
  close: X,
  'close-others': ListX,
  'close-right': ArrowRightToLine,
  'copy-link': Link2,
  'open-page': ExternalLink,
}

function parseTab(value: string) {
  return value || null
}

function pageWindowOf(views: readonly WorkView[] | null, tab: string): PageWindow | null {
  const view = viewOfTab(views, tab)?.view
  return view
    ? {
        name: localized(view.name),
        plugin: view.plugin,
        key: view.key,
        global: view.global,
        sidebar: view.status?.sidebar ?? null,
      }
    : null
}

function TabMenuContent({
  menu,
  panel,
  views,
  projectId,
  threadId,
}: {
  menu: ItemMenuState<string>
  panel: WorkPanelApi
  views: readonly WorkView[] | null
  projectId: string
  threadId: string | null
}) {
  const tx = useCopy(workPanelCopy)

  const state = panel.state
  const tab = menu.target
  if (!state?.tabs.includes(tab)) return null
  const page = pageWindowOf(views, tab)
  const run = (action: TabMenuAction) => {
    if (action === 'close') panel.close(tab)
    else if (action === 'close-others') panel.closeOthers(tab)
    else if (action === 'close-right') panel.closeRight(tab)
    else if (action === 'copy-link') {
      const path = windowPath(projectId, threadId, tab)
      if (path) copyWithToast(new URL(path, location.origin).href, tx.link)
    }
  }
  return (
    <>
      <ItemMenuTitle title={localized(tabLabel(tab, views, state))} />
      <ItemMenuGroups
        groups={tabMenuModel(state, tab, page)}
        openedBy={menu.openedBy}
        icons={TAB_MENU_ICONS}
        hrefOf={(action) => (action === 'open-page' && page ? windowPagePath(page, projectId) : null)}
        onRun={run}
      />
    </>
  )
}

export function WorkPanel({
  panel,
  views,
  projectId,
  threadId,
  owner,
  visible,
  activity,
  restarting,
  onRestart,
  renderThread,
  renderClimb,
  renderFiles,
  renderTextFile,
  listError = null,
  onRetryList,
  overlay = null,
}: {
  panel: WorkPanelApi
  views: readonly WorkView[] | null
  projectId: string
  threadId: string | null
  owner: string
  visible: boolean
  activity: ChatActivity
  restarting: ReadonlySet<string>
  onRestart: (view: WorkView) => void
  renderThread?: (threadId: string, shown: boolean) => ReactNode
  renderClimb?: (climbId: string) => ReactNode
  renderFiles?: (delivery: ViewDelivery, shown: boolean) => ReactNode
  renderTextFile?: (path: string, shown: boolean) => ReactNode
  listError?: string | null
  onRetryList?: () => void
  overlay?: ReactNode
}) {
  const tx = useCopy(workPanelCopy)

  const { panelShown } = useShell()
  const state = panel.state
  const active = state?.active ?? null
  const [bar, setBar] = useState<WindowBar>()
  const openKeys = new Set(state?.tabs ?? [])
  const root = useRef<HTMLDivElement>(null)
  const { menu, close } = useItemMenu(TAB_MENU_ATTR, parseTab, root)

  return (
    <div ref={root} className="flex min-h-0 flex-1 flex-col">
      <ItemMenu menu={menu} close={close} attr={TAB_MENU_ATTR} root={root}>
        {(shown) => (
          <TabMenuContent menu={shown} panel={panel} views={views} projectId={projectId} threadId={threadId} />
        )}
      </ItemMenu>
      <TabBar onSpace={setBar} owner={owner} panel={panel} views={views} activity={activity} />
      <div className="relative min-h-0 flex-1 sm:rounded-2xl sm:shadow-xs">
        {Object.entries(panel.mounted).map(([key, delivery]) => {
          const found = viewOfTab(views, key)
          const view = found?.view
          const shown = key === active
          const windowKey = view?.windowKey ?? null
          const params = windowParams(delivery.params, windowKey, found?.key ?? null)
          const BarIcon = pluginIcon(view?.icon ?? null)
          return (
            <div
              key={key}
              role="tabpanel"
              id={slotId(owner, key)}
              aria-labelledby={tabId(owner, key)}
              data-view-slot={key}
              data-active={shown}
              inert={!shown}
              aria-hidden={shown ? undefined : true}
              className={cn('absolute inset-0 flex flex-col', shown ? 'z-[1]' : 'pointer-events-none invisible')}
            >
              {view?.key === CLIMB_WINDOW && found?.key && renderClimb ? (
                renderClimb(found.key)
              ) : view?.key === FILES_WINDOW && renderFiles ? (
                renderFiles(delivery, shown && visible && panelShown)
              ) : view?.key === FILE_WINDOW && found?.key && renderTextFile ? (
                renderTextFile(found.key, shown && visible && panelShown)
              ) : view?.plugin === CONSOLE_MCP_NAME && found?.key && renderThread ? (
                renderThread(found.key, shown && visible && panelShown)
              ) : (
                <WindowBarContext.Provider value={bar}>
                  <PluginPane
                    status={view?.status}
                    viewUrl={view?.viewUrl}
                    onRestart={() => view && onRestart(view)}
                    restarting={view ? restarting.has(view.plugin) : false}
                    query={viewQuery(view?.global ? projectId : null, params, owner)}
                    owner={owner}
                    source={key}
                    delivery={params === delivery.params ? delivery : { ...delivery, params }}
                    shown={shown && visible && panelShown}
                    bar={{ name: localized(view?.name ?? tabLabel(key, views, state)), icon: <BarIcon /> }}
                  />
                </WindowBarContext.Provider>
              )}
            </div>
          )
        })}
        {state === null ? (
          <div className="absolute inset-0 z-[1] flex flex-col bg-background">
            {listError && onRetryList ? (
              <FailureArea data-window-list-error title={tx.listFailed} error={listError} onRetry={onRetryList} />
            ) : (
              <LoadingArea title={tx.opening} />
            )}
          </div>
        ) : active === NEW_TAB ? (
          <div
            role="tabpanel"
            id={slotId(owner, NEW_TAB)}
            aria-labelledby={tabId(owner, NEW_TAB)}
            className="absolute inset-0 z-[1] bg-background"
          >
            <NewTabPage views={views ?? []} openKeys={openKeys} onOpen={(key) => panel.open(key, null)} />
          </div>
        ) : null}
        {overlay}
      </div>
    </div>
  )
}
