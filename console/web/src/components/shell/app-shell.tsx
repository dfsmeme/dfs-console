import { Button } from '@dfs/ui/components/ui/button'
import { SidebarProvider, useSidebar } from '@dfs/ui/components/ui/sidebar'
import { cn } from '@dfs/ui/lib/utils'
import { Menu } from 'lucide-react'
import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { flushSync } from 'react-dom'
import { DirectoryPickerHost } from '@/components/directory-picker'
import { FirstRun } from '@/components/first-run'
import { DeleteProjectDialog } from '@/components/projects/delete-project-dialog'
import { ICON_SM_GHOST_AT_START } from '@/lib/ghost-edge'
import { WIDE_QUERY } from '@/lib/layout'
import {
  clampPanelWidth,
  panelWidth,
  railWidth,
  sidebarCollapsed as resolveSidebarCollapsed,
  SIDEBAR_COLLAPSED_KEY,
  shareOf,
  sidebarCrowded,
  useOptionalBooleanPref,
  usePanelShare,
  workspaceSpace,
} from '@/lib/layout-prefs'
import { useMediaQuery, usePathname } from '@/lib/router'
import { appShellCopy } from '../../copy/components/shell/app-shell'
import { useCopy } from '../../lib/language'
import { AddProjectHost } from './add-project-host'
import { WorkspaceSplitter } from './chat-panel'
import { type Crumb, PathRow } from './content-header'
import { LibraryLayer, useLibraryLayer } from './library-layer'
import { NeedsYouDot } from './needs-you'
import { type PageActionItem, PageActions } from './page-actions'
import { SHELL_DEFAULTS, ShellContext, type ShellControls, useShell } from './shell-context'
import { Sidebar, type SidebarActive, type SidebarConversation } from './sidebar'
import { MobileUploadsButton, MobileUploadsSheet, useUploadsRefresh } from './upload-badge'

type MobileView = 'chat' | 'panel'

function subscribeResize(onChange: () => void) {
  window.addEventListener('resize', onChange)
  return () => window.removeEventListener('resize', onChange)
}

function useWindowWidth() {
  return useSyncExternalStore(subscribeResize, () => window.innerWidth)
}

function useElementWidth(ref: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    setWidth(element.getBoundingClientRect().width)
    const observer = new ResizeObserver(([entry]) => {
      if (entry) flushSync(() => setWidth(entry.contentRect.width))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])
  return width
}

function useCloseOnNavigate(close: () => void) {
  const pathname = usePathname()
  useEffect(() => {
    if (pathname) close()
  }, [pathname, close])
}

interface FrameProps {
  active: SidebarActive
  conversation: SidebarConversation | null
  children: ReactNode
}

export function ShellFrame(props: FrameProps) {
  const wide = useMediaQuery(WIDE_QUERY)
  const windowWidth = useWindowWidth()
  const [chosenCollapsed, setSidebarCollapsed] = useOptionalBooleanPref(SIDEBAR_COLLAPSED_KEY)
  const crowded = sidebarCrowded(windowWidth)
  const [peeking, setPeeking] = useState(false)
  useEffect(() => {
    if (!crowded) setPeeking(false)
  }, [crowded])
  const sidebarCollapsed = resolveSidebarCollapsed(chosenCollapsed, crowded, peeking)
  const changeSidebarCollapsed = useCallback(
    (next: boolean) => (crowded ? setPeeking(!next) : setSidebarCollapsed(next)),
    [crowded, setSidebarCollapsed],
  )
  const inSettings = props.active?.kind === 'settings'
  return (
    <SidebarProvider
      open={inSettings || (!sidebarCollapsed && props.active?.kind !== 'page')}
      onOpenChange={(open) => {
        if (!inSettings) changeSidebarCollapsed(!open)
      }}
      style={
        {
          '--sidebar-width': `${windowWidth - workspaceSpace(windowWidth, false)}px`,
          '--sidebar-width-icon': `${railWidth(windowWidth)}px`,
          '--page-width': wide ? `${workspaceSpace(windowWidth, true)}px` : '100%',
          '--workspace-width': wide ? `${workspaceSpace(windowWidth, sidebarCollapsed)}px` : '100%',
        } as CSSProperties
      }
      className="h-svh min-h-0 overflow-hidden bg-background"
    >
      <ShellBody {...props} wide={wide} />
    </SidebarProvider>
  )
}

function ShellBody({ active, conversation, children, wide }: FrameProps & { wide: boolean }) {
  useUploadsRefresh()
  const { setOpenMobile } = useSidebar()
  const [mobileView, setMobileView] = useState<MobileView>('chat')

  const closeDrawer = useCallback(() => setOpenMobile(false), [setOpenMobile])
  const openDrawer = useCallback(() => setOpenMobile(true), [setOpenMobile])
  useCloseOnNavigate(closeDrawer)
  const library = useLibraryLayer(conversation)
  const { open: openLibrary, close: closeLibrary } = library
  useCloseOnNavigate(closeLibrary)
  const covered = library.target !== null
  const controls = useMemo<ShellControls>(
    () => ({
      ...SHELL_DEFAULTS,
      wide,
      closeDrawer,
      openDrawer,
      chatShown: wide || mobileView === 'chat',
      showChat: (shown) => {
        if (!wide) setMobileView(shown ? 'chat' : 'panel')
      },
      panelShown: !wide && mobileView === 'panel',
      showPanel: () => {
        if (!wide) setMobileView('panel')
      },
      openLibrary,
    }),
    [wide, closeDrawer, openDrawer, mobileView, openLibrary],
  )

  return (
    <ShellContext.Provider value={controls}>
      <div className="contents" inert={covered}>
        <Sidebar active={active} conversation={conversation} />
      </div>
      <div data-main inert={covered} className="relative min-h-0 min-w-0 flex-1 overflow-clip bg-background">
        {children}
      </div>
      {library.target ? (
        <LibraryLayer
          key={`${library.target.projectId} ${library.target.owner}`}
          target={library.target}
          inConversation={active?.kind === 'conversation'}
          onClose={closeLibrary}
        />
      ) : null}
      {wide ? null : <MobileUploadsSheet />}
      <AddProjectHost />
      <DeleteProjectDialog />
      <DirectoryPickerHost />
      <FirstRun />
    </ShellContext.Provider>
  )
}

export function MobileBar({
  title,
  hint,
  leading,
  end,
  actions = [],
}: {
  title: string
  hint?: string
  leading?: ReactNode
  end?: ReactNode
  actions?: readonly PageActionItem[]
}) {
  const copy = useCopy(appShellCopy)

  const { openDrawer } = useShell()
  const titleRef = useRef<HTMLSpanElement>(null)
  return (
    <header
      className="relative flex h-12 shrink-0 items-center gap-1 overflow-hidden border-b bg-background px-4"
      data-mobile-bar
    >
      <Button
        variant="ghost"
        size="icon-sm"
        data-mobile-menu-trigger
        aria-label={copy.openMenu}
        title={copy.menu}
        onClick={openDrawer}
        className={cn(ICON_SM_GHOST_AT_START, 'relative')}
      >
        <Menu />
        <NeedsYouDot />
      </Button>
      <div className="flex min-w-0 flex-1 items-center gap-2 px-1">
        {leading}
        <span ref={titleRef} className="min-w-0 truncate font-medium text-foreground text-sm" title={hint}>
          {title}
        </span>
      </div>
      <MobileUploadsButton />
      {end}
      <PageActions actions={actions} title={titleRef} fit />
    </header>
  )
}

export function ContentFrame({
  crumbs,
  actions,
  shown = true,
  children,
}: {
  crumbs: Crumb[]
  actions?: readonly PageActionItem[]
  shown?: boolean
  children: ReactNode
}) {
  const { wide } = useShell()
  return (
    <main
      data-content={shown ? '' : 'kept'}
      inert={!shown}
      aria-hidden={!shown || undefined}
      className={cn(
        'absolute inset-0 z-10 flex min-h-0 min-w-0 flex-col overflow-hidden bg-background',
        !shown && 'pointer-events-none invisible w-(--page-width)',
      )}
    >
      {wide ? (
        <PathRow crumbs={crumbs} actions={actions} />
      ) : (
        <MobileBar title={crumbs[0]?.label ?? ''} actions={actions} />
      )}
      {children}
    </main>
  )
}

export function Workspace({ chat, panel }: { chat: ReactNode; panel: ReactNode }) {
  const copy = useCopy(appShellCopy)

  const { wide, panelMode: mode, chatShown, panelShown } = useShell()
  const containerRef = useRef<HTMLDivElement>(null)
  const space = useElementWidth(containerRef)
  const [share, setShare] = usePanelShare()
  const [dragWidth, setDragWidth] = useState<number | null>(null)
  const width = dragWidth === null ? panelWidth(share, space) : clampPanelWidth(dragWidth, space)
  const split = wide && mode === 'split'
  const panelParked = !panelShown

  return (
    <div
      ref={containerRef}
      data-workspace
      data-panel-mode={wide ? mode : chatShown ? 'chat' : 'panel'}
      className={cn('relative flex min-h-0 min-w-0 flex-1 bg-sidebar sm:flex-row-reverse', !wide && 'flex-col')}
    >
      <section
        aria-label={copy.thread}
        data-chat-panel
        className={cn(
          'flex min-h-0 min-w-0 flex-1 flex-col',
          panelParked && 'bg-background/60',
          !chatShown && 'hidden',
        )}
      >
        {chat}
      </section>
      <section
        aria-label={copy.workPanel}
        data-work-panel
        inert={panelParked}
        aria-hidden={panelParked || undefined}
        style={wide && mode !== 'maximized' ? { width } : undefined}
        className={cn(
          'flex min-h-0 flex-col bg-sidebar sm:pb-3',
          panelParked ? 'pointer-events-none invisible absolute inset-y-0 start-0' : 'relative',
          wide ? (mode === 'maximized' ? 'min-w-0 flex-1' : 'shrink-0') : 'flex-1',
          !wide && panelParked && 'end-0',
        )}
      >
        {split ? (
          <WorkspaceSplitter
            width={width}
            onResize={setDragWidth}
            onResizeEnd={(next) => {
              setDragWidth(null)
              setShare(shareOf(next, space))
            }}
          />
        ) : null}
        {panel}
      </section>
    </div>
  )
}
