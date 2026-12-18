import { copyOf, localized } from '@dfs/contracts'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@dfs/ui/components/ui/empty'
import { Menu, MenuGroup, MenuGroupLabel, MenuItem, MenuPopup, MenuTrigger } from '@dfs/ui/components/ui/menu'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { cn } from '@dfs/ui/lib/utils'
import {
  AppWindow,
  ArrowRightToLine,
  CheckIcon,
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
  type Ref,
  useCallback,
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
  MENU_COUNT_EXTRA,
  type MenuWidths,
  planWithMenu,
  type StripSizes,
  sharedBudget,
  stepTab,
  TAB_NAME_MAX,
  TAB_WHEEL_IDLE_MS,
  TAB_WHEEL_STEP,
  VIEW_TOOLS_MIN,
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
  pinned = false,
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
  pinned?: boolean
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
          pinned && !active && 'group-data-compact/pinned:min-w-0 group-data-compact/pinned:px-2',
        )}
      >
        {icon}
        <TabName
          label={label}
          data-tab-part
          data-tab-name
          className={cn(
            'min-w-0 max-w-[var(--tab-cap,11rem)]',
            closable && !active && 'group-hover/tab:[mask-image:linear-gradient(to_left,transparent_16px,#000_30px)]',
            pinned && !active && 'group-data-compact/pinned:hidden',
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
            pinned && !active && 'group-data-compact/pinned:hidden',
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

const TAB_CAP = '--tab-cap'

function widthOf(element: Element | null | undefined) {
  return element?.getBoundingClientRect().width ?? 0
}

function gapOf(element: HTMLElement | null) {
  return element ? Number.parseFloat(getComputedStyle(element).columnGap) || 0 : 0
}

function chipsOf(list: HTMLElement | null) {
  return list ? [...list.querySelectorAll<HTMLElement>('[data-work-tab]')] : []
}

function useTabLayout({
  active,
  layout,
  shares,
  wide,
  onSpace,
  onStep,
  others,
  pinned,
}: {
  others: boolean
  pinned: boolean
  active: string
  layout: string
  shares: boolean
  wide: boolean
  onSpace: (bar: WindowBar) => void
  onStep: (direction: number) => void
}) {
  const rowRef = useRef<HTMLDivElement>(null)
  const areaRef = useRef<HTMLDivElement>(null)
  const pinnedRef = useRef<HTMLDivElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const newTabRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLButtonElement>(null)
  const controlsRef = useRef<HTMLDivElement>(null)
  const [hidden, setHidden] = useState(0)
  const start = useRef(0)
  const live = useRef({ active, shares, wide, onSpace, onStep, hidden })
  live.current = { active, shares, wide, onSpace, onStep, hidden }
  const menuWidths = useRef<Partial<MenuWidths>>({})
  const fitRef = useRef<(() => void) | null>(null)

  useLayoutEffect(() => {
    const row = rowRef.current
    const area = areaRef.current
    if (!row || !area) return
    const layOut = () => {
      const pinned = pinnedRef.current
      const viewport = viewportRef.current
      const list = listRef.current
      const chips = chipsOf(list)
      pinned?.removeAttribute('data-compact')
      for (const chip of chips) chip.style.removeProperty(TAB_CAP)
      viewport?.style.removeProperty('width')
      const pinnedFull = widthOf(pinned)
      pinned?.setAttribute('data-compact', '')
      const pinnedCompact = widthOf(pinned)
      pinned?.removeAttribute('data-compact')
      const boxes = chips.map((chip) => {
        const rect = chip.getBoundingClientRect()
        return { width: rect.width, name: widthOf(chip.querySelector('[data-tab-name]')) }
      })
      const index = chips.findIndex((chip) => chip.dataset.workTab === live.current.active)
      const gap = gapOf(area)
      const sizes: StripSizes = {
        gap,
        buttons: widthOf(newTabRef.current) + gap,
        pinnedFull,
        pinnedCompact,
        others: boxes,
        otherGap: gapOf(list),
        active: index < 0 ? null : index,
      }
      const style = getComputedStyle(row)
      const padStart = Number.parseFloat(style.paddingLeft) || 0
      const padEnd = Number.parseFloat(style.paddingRight) || 0
      const rowGap = gapOf(row)
      const controls = widthOf(controlsRef.current)
      const { wide, shares, onSpace } = live.current
      const available = row.clientWidth - padStart - padEnd - (wide ? controls + 2 * rowGap : 0)
      const menuNow = widthOf(menuRef.current)
      menuWidths.current[live.current.hidden ? 'counted' : 'plain'] = menuNow
      const menu = {
        plain: menuWidths.current.plain ?? menuNow - MENU_COUNT_EXTRA,
        counted: menuWidths.current.counted ?? menuNow + MENU_COUNT_EXTRA,
      }
      const shared = planWithMenu(sizes, menu, (next) => sharedBudget(available, next), start.current)
      const plan = wide && shares ? shared : planWithMenu(sizes, menu, () => available, start.current)
      start.current = plan.first
      if (plan.compact) pinned?.setAttribute('data-compact', '')
      chips.forEach((chip, index) => {
        const cap = index === sizes.active ? plan.activeCap : plan.cap
        if (cap !== null) chip.style.setProperty(TAB_CAP, `${cap}px`)
      })
      if (viewport) {
        viewport.style.width = `${plan.view}px`
        const first = chips[plan.first]
        viewport.scrollLeft = first && list ? first.getBoundingClientRect().left - list.getBoundingClientRect().left : 0
      }
      setHidden(plan.hidden)
      const slot = available - shared.width
      onSpace(
        wide && slot >= VIEW_TOOLS_MIN
          ? {
              left: Math.ceil(padStart + shared.width + rowGap),
              right: Math.ceil(padEnd + controls + rowGap),
              height: row.getBoundingClientRect().height,
            }
          : undefined,
      )
    }
    let wheel = 0
    let wheelAt = 0
    const onWheel = (event: WheelEvent) => {
      const delta = wheelToScroll(event, area.clientWidth)
      if (!delta) return
      event.preventDefault()
      if (event.timeStamp - wheelAt > TAB_WHEEL_IDLE_MS) wheel = 0
      wheelAt = event.timeStamp
      wheel += delta
      if (Math.abs(wheel) < TAB_WHEEL_STEP) return
      live.current.onStep(Math.sign(wheel))
      wheel = 0
    }
    area.addEventListener('wheel', onWheel, { passive: false })
    fitRef.current = layOut
    layOut()
    return () => {
      fitRef.current = null
      area.removeEventListener('wheel', onWheel)
    }
  }, [])

  const watched = `${wide}\n${others}\n${pinned}`
  useLayoutEffect(() => {
    if (!watched) return
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => fitRef.current?.())
    })
    for (const element of [rowRef.current, pinnedRef.current, listRef.current, controlsRef.current])
      if (element) observer.observe(element)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [watched])

  const refit = [layout, shares, wide, hidden].join('\n')
  useLayoutEffect(() => {
    if (refit) fitRef.current?.()
  }, [refit])

  return { rowRef, areaRef, pinnedRef, viewportRef, listRef, newTabRef, menuRef, controlsRef, hidden }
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
  triggerRef,
  entries,
  hidden,
  active,
  onSelect,
}: {
  triggerRef: Ref<HTMLButtonElement>
  entries: TabEntry[]
  hidden: number
  active: string
  onSelect: (tab: string) => void
}) {
  const tx = useCopy(workPanelCopy)

  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            ref={triggerRef}
            variant="ghost"
            size={hidden ? 'sm' : 'icon-sm'}
            aria-label={hidden ? tx.allTabsHidden(hidden) : tx.allTabs}
            title={tx.allTabs}
            data-work-tab-list
            data-hidden-tabs={hidden || undefined}
            className={cn(
              'shrink-0 text-muted-foreground data-popup-open:bg-accent data-popup-open:text-foreground',
              hidden && 'gap-1 px-1.5 tabular-nums',
            )}
          />
        }
      >
        <Ellipsis />
        {hidden ? <span aria-hidden="true">{hidden}</span> : null}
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

function TabRow({
  owner,
  panel,
  state,
  views,
  activity,
  shares,
  onSpace,
}: {
  owner: string
  panel: WorkPanelApi
  state: PanelState
  views: readonly WorkView[] | null
  activity: ChatActivity
  shares: boolean
  onSpace: (bar: WindowBar) => void
}) {
  const tx = useCopy(workPanelCopy)
  const { wide } = useShell()
  const all = tabEntries(state, views)
  const pinnedEntries = all.filter(({ tab }) => panel.pinned.includes(tab))
  const otherEntries = all.filter(({ tab }) => !panel.pinned.includes(tab))
  const entries = [...pinnedEntries, ...otherEntries]
  const layout = [state.active, ...entries.map(({ tab, label }) => `${tab}\n${label}`)].join('\n\n')
  const index = entries.findIndex(({ tab }) => tab === state.active)
  const onStep = (direction: number) => {
    const tab = entries[stepTab(index, direction, entries.length)]?.tab
    if (tab && tab !== state.active) panel.select(tab)
  }
  const strip = useTabLayout({
    active: state.active,
    layout,
    shares,
    wide,
    onSpace,
    onStep,
    others: otherEntries.length > 0,
    pinned: pinnedEntries.length > 0,
  })

  const focusTab = (key: string) => {
    panel.select(key)
    requestAnimationFrame(() => document.getElementById(tabId(owner, key))?.focus({ preventScroll: true }))
  }
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = entries.length - 1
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
    const tab = target === null ? undefined : entries[target]?.tab
    if (!tab) return
    event.preventDefault()
    focusTab(tab)
  }
  const chip = ({ tab, label, Icon }: TabEntry, index: number, pinned: boolean) => (
    <TabChip
      key={tab}
      owner={owner}
      tab={tab}
      label={label}
      pinned={pinned}
      icon={
        pinned || tabRefOf(tab)?.key ? (
          <Icon
            data-tab-part
            className={cn('size-4 shrink-0', pinned && 'hidden group-data-compact/pinned:block')}
            aria-hidden="true"
          />
        ) : null
      }
      active={tab === state.active}
      closable={canCloseTab(state, tab)}
      onSelect={() => panel.select(tab)}
      onClose={() => panel.close(tab)}
      onKeyDown={(event) => onKeyDown(event, index)}
    />
  )

  return (
    <div
      ref={strip.rowRef}
      className="pointer-events-none relative z-10 flex h-12 shrink-0 items-center gap-1 px-2 sm:h-14 sm:px-3"
      style={{ [TAB_CAP]: `${TAB_NAME_MAX}px` } as CSSProperties}
      data-work-tabs
    >
      <div ref={strip.areaRef} className="pointer-events-auto flex shrink-0 items-center gap-1" data-work-tab-area>
        <div role="tablist" aria-label={tx.panelTabs} className="flex items-center gap-1">
          {pinnedEntries.length ? (
            <div ref={strip.pinnedRef} className="group/pinned flex shrink-0 items-center gap-0.5" data-work-tab-pinned>
              {pinnedEntries.map((entry, index) => chip(entry, index, true))}
            </div>
          ) : null}
          {otherEntries.length ? (
            <div ref={strip.viewportRef} className="shrink-0 overflow-hidden" data-work-tab-strip>
              <div ref={strip.listRef} className="flex w-max items-center gap-0.5 py-2">
                {otherEntries.map((entry, index) => chip(entry, pinnedEntries.length + index, false))}
              </div>
            </div>
          ) : null}
        </div>
        <Button
          ref={strip.newTabRef}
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
        <TabListMenu
          triggerRef={strip.menuRef}
          entries={entries}
          hidden={strip.hidden}
          active={state.active}
          onSelect={panel.select}
        />
      </div>
      {wide ? (
        <>
          <div className="min-w-0 flex-1" />
          <div ref={strip.controlsRef} className="pointer-events-auto flex shrink-0 items-center">
            <PanelModeControls activity={activity} />
          </div>
        </>
      ) : null}
    </div>
  )
}

function TabBar({
  owner,
  panel,
  views,
  activity,
  shares,
  onSpace,
}: {
  onSpace: (bar: WindowBar) => void
  owner: string
  panel: WorkPanelApi
  views: readonly WorkView[] | null
  activity: ChatActivity
  shares: boolean
}) {
  const state = panel.state
  const ready = !!state
  useLayoutEffect(() => {
    if (!ready) onSpace(undefined)
  }, [ready, onSpace])
  if (!state) return <div className="h-14 shrink-0" />
  return (
    <TabRow
      owner={owner}
      panel={panel}
      state={state}
      views={views}
      activity={activity}
      shares={shares}
      onSpace={onSpace}
    />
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
  const [sharing, setSharing] = useState<ReadonlySet<string>>(() => new Set())
  const onSharedBar = useCallback(
    (key: string, shared: boolean) =>
      setSharing((current) => {
        if (current.has(key) === shared) return current
        const next = new Set(current)
        if (shared) next.add(key)
        else next.delete(key)
        return next
      }),
    [],
  )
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
      <TabBar
        onSpace={setBar}
        owner={owner}
        panel={panel}
        views={views}
        activity={activity}
        shares={active !== null && sharing.has(active)}
      />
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
                    onSharedBar={(shared) => onSharedBar(key, shared)}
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
