import { localized, viewParamsQuery } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import {
  SidebarContent,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  Sidebar as SidebarRoot,
  useSidebar,
} from '@dfs/ui/components/ui/sidebar'
import { TooltipProvider } from '@dfs/ui/components/ui/tooltip'
import { cn } from '@dfs/ui/lib/utils'
import {
  ExternalLink,
  FolderTree,
  LayoutList,
  LayoutPanelLeft,
  Link2,
  type LucideIcon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  Plus,
  Search,
  Settings,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import {
  copyWithToast,
  ItemMenu,
  ItemMenuGroups,
  type ItemMenuState,
  ItemMenuTitle,
  MENU_ROW_CLASS,
  useItemMenu,
} from '@/components/item-menu'
import { BookmarksSection } from '@/components/items/bookmarks-section'
import { ItemsDialog, type ItemsDialogMode } from '@/components/items/items-dialog'
import { pluginIcon } from '@/components/plugin-icon'
import { primaryModifierLabel } from '@/components/projects/palette'
import { SettingsSidebar } from '@/components/settings/settings-nav'
import { useAttentionNow } from '@/lib/attention-clock'
import { defaultProject } from '@/lib/default-project'
import { useGlobalPlugins } from '@/lib/global-plugins'
import { quoteItem, sourcePath } from '@/lib/item-open'
import { showsContent, usePanelParams } from '@/lib/panel-params'
import {
  type FilesMenuAction,
  filesMenuModel,
  PLUGIN_MENU_ATTR,
  type PluginMenuAction,
  pluginMenuModel,
} from '@/lib/plugin-menu'
import { kindTotals, shownBookmarks, useProjectItems } from '@/lib/project-items'
import { knowProjectPlugins, useProjectEntry } from '@/lib/project-plugins'
import { useCachedProjectList, useDraftAccess } from '@/lib/projects'
import { Link, navigate } from '@/lib/router'
import { conversationPath, filesPath, pagePath, panelUrl, projectPath } from '@/lib/routes'
import { useSettings } from '@/lib/settings'
import { settingsPath } from '@/lib/settings-sections'
import { useThreadFilter } from '@/lib/thread-filter'
import { showsWorkflow, workflowEntries } from '@/lib/workflow'
import type { PluginStatus } from '../../../../shared/api'
import { itemKindId, type ProjectItemInfo } from '../../../../shared/items'
import { pluginSectionId } from '../../../../shared/plugin-sections'
import { FILES_WINDOW } from '../../../../shared/project-files'
import { projectLabel } from '../../../../shared/project-title'
import { itemsCopy } from '../../copy/components/items/items'
import { sidebarCopy } from '../../copy/components/shell/sidebar'
import { useCopy } from '../../lib/language'
import { pickLibraries } from './library-layer'
import { RailNeedsYou, useNeedsRows } from './needs-you'
import { ProjectSwitcher } from './new-thread-menu'
import { ProjectFind } from './project-find'
import { useShell } from './shell-context'
import { SECTION_HEAD, SECTION_TITLE } from './sidebar-section'
import { type SidebarThreads, ThreadsSection, useSidebarThreads } from './thread-list'
import { SidebarUploads } from './upload-badge'

export interface SidebarConversation {
  projectId: string
  threadId: string | null
}

export type SidebarActive =
  | { kind: 'projects' }
  | { kind: 'settings' }
  | { kind: 'page'; pluginId: string }
  | { kind: 'files'; projectId: string | null }
  | { kind: 'conversation'; projectId: string; threadId: string | null; tab: string | null }
  | null

const HINT_DELAY_MS = 300

function NavLink({
  to,
  label,
  icon: Icon,
  current,
  onSelect,
  className,
  value = null,
  ...rest
}: {
  to: string
  label: string
  icon: LucideIcon
  current: boolean
  onSelect?: () => void
  className?: string
  value?: string | null
} & { [key: `data-${string}`]: string | undefined }) {
  const { closeDrawer } = useShell()
  return (
    <SidebarMenuItem className="min-w-0">
      <SidebarMenuButton
        {...rest}
        isActive={current}
        className={cn(
          'gap-2.5 text-foreground/80 max-sm:h-10 data-[active=true]:bg-sidebar-current data-[active=true]:nav-current',
          className,
        )}
        aria-current={current ? 'page' : undefined}
        title={value ? `${label} · ${value}` : label}
        onClick={() => {
          onSelect?.()
          closeDrawer()
        }}
        render={<Link to={to} />}
      >
        <Icon aria-hidden="true" />
        <span className={cn('min-w-0 flex-1 truncate', value && 'shrink-0 flex-none')}>{label}</span>
        {value ? (
          <span
            className="ms-auto min-w-0 truncate font-normal text-muted-foreground text-xs tabular-nums"
            data-nav-value
          >
            {value}
          </span>
        ) : null}
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

function parseId(value: string) {
  return value || null
}

export function sidebarEntries(plugins: readonly PluginStatus[] | null) {
  return (plugins ?? []).filter((plugin) => plugin.sidebar === 'page' || (plugin.sidebar === 'panel' && plugin.panel))
}

function pluginLink(plugin: PluginStatus, conversation: SidebarConversation | null) {
  if (plugin.sidebar === 'page')
    return pagePath(plugin.pluginId, plugin.workspace?.library ? null : (conversation?.projectId ?? null))
  if (!conversation) return null
  return panelUrl(conversationPath(conversation.projectId, conversation.threadId), '', {
    tab: plugin.pluginId,
    view: null,
  })
}

const PLUGIN_ROW = cn(MENU_ROW_CLASS, 'data-[menu-open=true]:not-data-[active=true]:bg-sidebar-accent')

function filesPanelPath(conversation: SidebarConversation) {
  return panelUrl(conversationPath(conversation.projectId, conversation.threadId), '', {
    tab: FILES_WINDOW,
    view: null,
  })
}

function filesLink(active: SidebarActive, projectId: string | null) {
  return active?.kind === 'conversation' ? filesPanelPath(active) : filesPath(projectId)
}

function FilesItem({
  active,
  projectId,
  value,
}: {
  active: SidebarActive
  projectId: string | null
  value: string | null
}) {
  const tx = useCopy(sidebarCopy)
  const { showPanel } = useShell()
  const inConversation = active?.kind === 'conversation' ? active : null
  const to = filesLink(active, projectId)
  const onPage = active?.kind === 'files' && (active.projectId === null || active.projectId === projectId)
  return (
    <NavLink
      to={to}
      label={tx.files}
      icon={FolderTree}
      current={onPage || inConversation?.tab === FILES_WINDOW}
      onSelect={inConversation ? showPanel : undefined}
      className={PLUGIN_ROW}
      value={value}
      data-sidebar-item="files"
      {...{ [PLUGIN_MENU_ATTR]: FILES_WINDOW }}
    />
  )
}

const PLUGIN_MENU_ICONS: Record<PluginMenuAction, LucideIcon> = {
  open: LayoutList,
  'open-tab': ExternalLink,
  'copy-link': Link2,
  settings: Settings,
}

const FILES_MENU_ICONS: Record<FilesMenuAction, LucideIcon> = {
  open: FolderTree,
  'open-panel': PanelRight,
  'open-tab': ExternalLink,
  'copy-link': Link2,
}

function FilesMenuContent({
  menu,
  active,
  projectId,
  conversation,
}: {
  menu: ItemMenuState<string>
  active: SidebarActive
  projectId: string | null
  conversation: SidebarConversation | null
}) {
  const tx = useCopy(sidebarCopy)
  const { showPanel, closeDrawer } = useShell()
  const to = filesLink(active, projectId)
  const run = (action: FilesMenuAction) => {
    if (action === 'copy-link') {
      copyWithToast(new URL(to, location.origin).href, tx.link)
      return
    }
    const target = action === 'open-panel' && conversation ? filesPanelPath(conversation) : to
    if (action === 'open-panel' || active?.kind === 'conversation') showPanel()
    closeDrawer()
    navigate(target)
  }
  return (
    <>
      <ItemMenuTitle title={tx.files} />
      <ItemMenuGroups
        groups={filesMenuModel(conversation !== null)}
        openedBy={menu.openedBy}
        icons={FILES_MENU_ICONS}
        hrefOf={(action) => (action === 'open-tab' ? to : null)}
        onRun={run}
      />
    </>
  )
}

function PluginMenuContent({
  menu,
  plugins,
  conversation,
}: {
  menu: ItemMenuState<string>
  plugins: readonly PluginStatus[]
  conversation: SidebarConversation | null
}) {
  const tx = useCopy(sidebarCopy)

  const { showPanel, closeDrawer } = useShell()
  const { snapshot } = useSettings()
  const plugin = plugins.find((candidate) => candidate.pluginId === menu.target)
  const to = plugin ? pluginLink(plugin, conversation) : null
  if (!plugin || !to) return null
  const section = pluginSectionId(plugin.pluginId)
  const hasSettings = snapshot ? snapshot.sections.some((candidate) => candidate.id === section) : null
  const Icon = pluginIcon(plugin.icon)
  const run = (action: PluginMenuAction) => {
    switch (action) {
      case 'open':
        if (plugin.sidebar !== 'page') showPanel()
        closeDrawer()
        navigate(to)
        return
      case 'copy-link':
        copyWithToast(new URL(to, location.origin).href, tx.link)
        return
      case 'settings':
        closeDrawer()
        navigate(settingsPath(section))
        return
    }
  }
  return (
    <>
      <ItemMenuTitle title={localized(plugin.name)} />
      <ItemMenuGroups
        groups={pluginMenuModel(hasSettings)}
        openedBy={menu.openedBy}
        icons={{ ...PLUGIN_MENU_ICONS, open: Icon }}
        hrefOf={(action) => (action === 'open-tab' ? to : null)}
        onRun={run}
      />
    </>
  )
}

const railLink =
  'flex min-h-15 flex-col items-center justify-center gap-1 rounded-xl text-muted-foreground text-xs outline-none hover:bg-sidebar-current/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:nav-current'

const railIcon =
  'grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none hover:bg-sidebar-current/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:nav-current'

function RailInbox({ data }: { data: SidebarThreads }) {
  const { threads, list, currentThread } = data
  const now = useAttentionNow(threads)
  const rows = useNeedsRows(threads, now, currentThread)
  const projects = useMemo(() => new Map(list?.projects.map((project) => [project.id, project])), [list])
  return <RailNeedsYou rows={rows} projects={projects} currentThread={currentThread} />
}

export function Sidebar({ active, conversation }: { active: SidebarActive; conversation: SidebarConversation | null }) {
  const tx = useCopy(sidebarCopy)
  const ix = useCopy(itemsCopy)
  const globals = useGlobalPlugins()
  const { state, isMobile, setOpenMobile, toggleSidebar } = useSidebar()
  const { closeDrawer, showPanel, openLibrary } = useShell()
  const list = useCachedProjectList()
  const filter = useThreadFilter(list?.projects ?? null)
  const project = defaultProject(
    list?.projects ?? null,
    active?.kind === 'projects' ? filter : null,
    conversation?.projectId ?? filter,
  )
  const projectId = project?.id ?? null
  const access = useDraftAccess(projectId)
  const target =
    projectId && conversation?.projectId === projectId && (conversation.threadId || access.grant) ? conversation : null
  const home = target ? conversationPath(target.projectId, target.threadId) : projectId ? projectPath(projectId) : '/'
  const { plugins } = useProjectEntry(projectId)
  useEffect(() => {
    if (projectId) knowProjectPlugins(projectId)
  }, [projectId])
  const projectItems = projectId ? sidebarEntries(plugins) : []
  const globalItems = sidebarEntries(globals)
  const pages = globalItems.filter((item) => item.sidebar === 'page')
  const links = [...projectItems, ...globalItems.filter((item) => item.sidebar === 'panel')]
  const content = (projectId ? [...(globals ?? []), ...(plugins ?? [])] : []).filter(
    (plugin) => plugin.panel && plugin.workspace?.content,
  )
  const workflow = projectId ? workflowEntries([...(globals ?? []), ...(plugins ?? [])], projectId) : []
  const activeTab = active?.kind === 'conversation' && active.projectId === projectId ? active.tab : null
  const panelParams = usePanelParams(projectId, activeTab)
  const picks = projectId ? pickLibraries(globals).length > 0 : false
  const remoteProject = Boolean(project?.remote)
  const items = useProjectItems(remoteProject ? null : projectId)
  const bookmarks = useMemo(() => shownBookmarks(items), [items])
  const [finding, setFinding] = useState<ItemsDialogMode | null>(null)
  const openItem = () => {
    showPanel()
    closeDrawer()
  }
  const quote = (item: ProjectItemInfo) => {
    if (!projectId) return
    setFinding(null)
    closeDrawer()
    void quoteItem(projectId, item, home, target !== null && active?.kind === 'conversation')
  }
  const pluginMenu = useItemMenu(PLUGIN_MENU_ATTR, parseId)
  const threadData = useSidebarThreads(active)
  const [pointerInside, setPointerInside] = useState(false)
  const [searching, setSearching] = useState(false)
  const collapsed = !isMobile && state === 'collapsed'
  const inPage = active?.kind === 'page'
  const inSettings = !isMobile && active?.kind === 'settings'
  const panelPath = (plugin: PluginStatus, params?: Record<string, string>) =>
    panelUrl(home, '', { tab: plugin.pluginId, view: viewParamsQuery(params) })
  const pickFromLibrary =
    picks && projectId
      ? () => {
          closeDrawer()
          openLibrary(projectId)
        }
      : null
  const rail = (
    <>
      <Link
        to={home}
        data-sidebar-item="workspace"
        title={tx.console}
        onClick={(event) => {
          if (target?.threadId === null && !access.current()) {
            event.preventDefault()
            return
          }
          closeDrawer()
        }}
        aria-current={active?.kind === 'conversation' ? 'page' : undefined}
        className={railLink}
      >
        <LayoutPanelLeft className="size-4.5" />
        {tx.console}
      </Link>
      {pages.map((plugin) => {
        const Icon = pluginIcon(plugin.icon)
        const label = localized(plugin.workspace?.library ?? plugin.name)
        return (
          <Link
            key={plugin.pluginId}
            to={pluginLink(plugin, target) ?? pagePath(plugin.pluginId)}
            title={label}
            className={cn(railLink, PLUGIN_ROW)}
            onClick={closeDrawer}
            aria-current={active?.kind === 'page' && active.pluginId === plugin.pluginId ? 'page' : undefined}
            data-sidebar-item={`plugin:${plugin.pluginId}`}
            {...{ [PLUGIN_MENU_ATTR]: plugin.pluginId }}
          >
            <Icon className="size-4.5" />
            <span className="max-w-full truncate">{label}</span>
          </Link>
        )
      })}
    </>
  )
  return (
    <TooltipProvider delay={HINT_DELAY_MS}>
      <SidebarRoot
        collapsible="icon"
        className="border-none text-foreground"
        aria-label={tx.sidebar}
        data-sidebar-state={collapsed ? 'collapsed' : 'expanded'}
      >
        <div className="flex h-full min-h-0 bg-sidebar text-foreground">
          <nav
            data-rail
            aria-label={tx.console}
            className="flex w-[var(--sidebar-width-icon,50px)] shrink-0 flex-col gap-1 overflow-y-auto overflow-x-hidden bg-foreground/[0.045] px-1 pb-3 max-sm:w-14"
          >
            <div className="flex h-14 shrink-0 items-center justify-center">
              <Link
                to="/"
                title={tx.allProjects}
                aria-label={tx.allProjects}
                aria-current={active?.kind === 'projects' ? 'page' : undefined}
                onClick={closeDrawer}
                className={railIcon}
                data-sidebar-item="projects-home"
              >
                <span
                  aria-hidden="true"
                  className="size-5 rounded-e-full bg-foreground [clip-path:polygon(0_0,100%_0,100%_100%,0_100%,46%_50%)]"
                />
              </Link>
            </div>
            {collapsed && !inPage ? (
              <button
                type="button"
                title={tx.expandSidebar}
                aria-label={tx.expandSidebar}
                data-sidebar-toggle
                onClick={toggleSidebar}
                className={cn(railIcon, 'mx-auto cursor-pointer')}
              >
                <PanelLeftOpen className="size-4.5" />
              </button>
            ) : null}
            {rail}
            {collapsed && !inPage && pickFromLibrary ? (
              <button
                type="button"
                onClick={pickFromLibrary}
                title={tx.pickTitle}
                aria-label={tx.pickTitle}
                className={cn(railLink, 'cursor-pointer')}
                data-project-pick="rail"
              >
                <Plus className="size-4.5" />
                {tx.pickShort}
              </button>
            ) : null}
            <div className="mt-auto flex flex-col items-center gap-1.5 pt-4">
              {collapsed ? <SidebarUploads /> : null}
              <button
                type="button"
                title={`${tx.find} (${primaryModifierLabel()} K)`}
                aria-label={tx.find}
                data-find-threads
                onClick={() => setSearching(true)}
                className={cn(railIcon, 'cursor-pointer')}
              >
                <Search className="size-4.5" />
              </button>
              <RailInbox data={threadData} />
              <Link
                to="/settings"
                title={tx.settings}
                aria-label={tx.settings}
                data-sidebar-item="settings"
                onClick={closeDrawer}
                aria-current={active?.kind === 'settings' ? 'page' : undefined}
                className={railIcon}
              >
                <Settings className="size-4.5" />
              </Link>
            </div>
          </nav>
          <div className={cn('flex min-h-0 min-w-0 flex-1 flex-col', collapsed && 'hidden')}>
            {inSettings ? <SettingsSidebar /> : null}
            <div data-project-sidebar className={cn('flex min-h-0 flex-1 flex-col', inSettings && 'hidden')}>
              <SidebarHeader className="h-14 shrink-0 flex-row items-center gap-0 px-2 py-0">
                <ProjectSwitcher current={project} onFind={() => setSearching(true)} />
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="text-muted-foreground"
                  aria-label={isMobile ? tx.closeMenu : tx.collapseSidebar}
                  title={isMobile ? tx.close : tx.collapseSidebar}
                  data-sidebar-toggle
                  onClick={() => (isMobile ? setOpenMobile(false) : toggleSidebar())}
                >
                  {isMobile ? <X /> : <PanelLeftClose />}
                </Button>
              </SidebarHeader>
              <SidebarContent
                className="gap-3 pb-2"
                onPointerEnter={(e) => {
                  if (e.pointerType === 'mouse') setPointerInside(true)
                }}
                onPointerLeave={() => setPointerInside(false)}
              >
                {workflow.length && !remoteProject ? (
                  <SidebarGroup aria-label={tx.workflow} className="py-0" data-project-workflow>
                    <div className={SECTION_HEAD}>
                      <span className="me-auto truncate px-2 font-medium text-xs">{tx.workflow}</span>
                    </div>
                    <SidebarMenu className="gap-0.5">
                      {workflow.map((entry) => (
                        <NavLink
                          key={entry.key}
                          label={localized(entry.shortcut.name)}
                          icon={pluginIcon(entry.shortcut.icon ?? entry.plugin.icon)}
                          to={panelPath(entry.plugin, entry.params)}
                          current={showsWorkflow(entry, activeTab, panelParams)}
                          data-workflow-entry={entry.key}
                          onSelect={showPanel}
                        />
                      ))}
                    </SidebarMenu>
                  </SidebarGroup>
                ) : null}
                <SidebarGroup aria-label={tx.content} className="py-0" hidden={remoteProject}>
                  <div className={SECTION_HEAD}>
                    <span className="me-auto truncate px-2 font-medium text-xs">{tx.content}</span>
                    {pickFromLibrary ? (
                      <button
                        type="button"
                        onClick={pickFromLibrary}
                        title={tx.pickTitle}
                        aria-label={tx.pickTitle}
                        className={cn(
                          SECTION_TITLE,
                          'shrink-0 cursor-pointer px-1.5 font-normal hover:text-foreground',
                        )}
                        data-project-pick
                      >
                        <Plus className="size-3.5" />
                        {tx.pick}
                      </button>
                    ) : null}
                    {projectId ? (
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="shrink-0"
                        aria-label={ix.find}
                        title={ix.find}
                        onClick={() => setFinding('find')}
                        data-items-find
                      >
                        <Search />
                      </Button>
                    ) : null}
                  </div>
                  <SidebarMenu className="gap-0.5">
                    <FilesItem
                      active={active}
                      projectId={projectId}
                      value={projectId && kindTotals(items.kinds, itemKindId(FILES_WINDOW, 'file'))}
                    />
                    {content.map((plugin) => {
                      const item = plugin.workspace?.content
                      return item ? (
                        <NavLink
                          key={plugin.pluginId}
                          label={localized(item.name)}
                          icon={pluginIcon(item.icon ?? plugin.icon)}
                          to={panelPath(plugin, item.params)}
                          current={showsContent(plugin, activeTab, panelParams)}
                          value={item.items ? kindTotals(items.kinds, itemKindId(plugin.pluginId, item.items)) : null}
                          data-project-content={plugin.pluginId}
                          onSelect={showPanel}
                        />
                      ) : null
                    })}
                    {links.map((plugin) => (
                      <NavLink
                        key={plugin.pluginId}
                        label={localized(plugin.name)}
                        icon={pluginIcon(plugin.icon)}
                        to={pluginLink(plugin, target) ?? panelPath(plugin)}
                        current={activeTab === plugin.pluginId}
                        onSelect={plugin.sidebar === 'panel' ? showPanel : undefined}
                        data-sidebar-item={`plugin:${plugin.pluginId}`}
                        {...{ [PLUGIN_MENU_ATTR]: plugin.pluginId }}
                      />
                    ))}
                  </SidebarMenu>
                </SidebarGroup>
                {projectId && !remoteProject ? (
                  <BookmarksSection
                    projectId={projectId}
                    bookmarks={bookmarks}
                    pathOf={(bookmark) => sourcePath(home, bookmark.source)}
                    onOpen={openItem}
                    onQuote={quote}
                    onAdd={() => setFinding('add')}
                  />
                ) : null}
                <ThreadsSection data={threadData} pointerInside={pointerInside} projectId={projectId} />
              </SidebarContent>
            </div>
            {collapsed ? null : (
              <div className="px-2 pb-2 empty:hidden">
                <SidebarUploads />
              </div>
            )}
          </div>
        </div>
        <ItemMenu menu={pluginMenu.menu} close={pluginMenu.close} attr={PLUGIN_MENU_ATTR}>
          {(shown) =>
            shown.target === FILES_WINDOW ? (
              <FilesMenuContent menu={shown} active={active} projectId={projectId} conversation={target} />
            ) : (
              <PluginMenuContent menu={shown} plugins={[...projectItems, ...globalItems]} conversation={target} />
            )
          }
        </ItemMenu>
      </SidebarRoot>
      <ProjectFind data={threadData} open={searching} onOpenChange={setSearching} />
      {projectId && project ? (
        <ItemsDialog
          projectId={projectId}
          projectName={projectLabel(project)}
          mode={finding}
          onClose={() => setFinding(null)}
          onOpen={(item) => {
            setFinding(null)
            openItem()
            navigate(sourcePath(home, item.source))
          }}
          onQuote={quote}
        />
      ) : null}
    </TooltipProvider>
  )
}
