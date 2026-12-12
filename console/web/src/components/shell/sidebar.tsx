import { localized } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import {
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  Sidebar as SidebarRoot,
  SidebarSeparator,
  useSidebar,
} from '@dfs/ui/components/ui/sidebar'
import { TooltipProvider } from '@dfs/ui/components/ui/tooltip'
import { cn } from '@dfs/ui/lib/utils'
import {
  ExternalLink,
  FolderKanban,
  FolderTree,
  LayoutList,
  Link2,
  type LucideIcon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  Settings,
  X,
} from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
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
import { useGlobalPlugins } from '@/lib/global-plugins'
import {
  type FilesMenuAction,
  filesMenuModel,
  PLUGIN_MENU_ATTR,
  type PluginMenuAction,
  pluginMenuModel,
} from '@/lib/plugin-menu'
import { knowProjectPlugins, useProjectEntry } from '@/lib/project-plugins'
import { Link, navigate } from '@/lib/router'
import { conversationPath, filesPath, pagePath, panelUrl } from '@/lib/routes'
import { useSettings } from '@/lib/settings'
import { settingsPath } from '@/lib/settings-sections'
import type { PluginStatus } from '../../../../shared/api'
import { pluginSectionId } from '../../../../shared/plugin-sections'
import { FILES_WINDOW } from '../../../../shared/project-files'
import { sidebarCopy } from '../../copy/components/shell/sidebar'
import { useCopy } from '../../lib/language'
import { NewThreadButton } from './new-thread-menu'
import { useShell } from './shell-context'
import { ThreadsSection } from './thread-list'
import { SidebarUploads } from './upload-badge'

export interface SidebarConversation {
  projectId: string
  threadId: string | null
}

export type SidebarActive =
  | { kind: 'projects' }
  | { kind: 'settings' }
  | { kind: 'page'; pluginId: string }
  | { kind: 'files' }
  | { kind: 'conversation'; projectId: string; threadId: string | null; tab: string | null }
  | null

export const SIDEBAR_WIDTH = '15rem'
export const SIDEBAR_WIDTH_ICON = '3.5rem'
const HINT_DELAY_MS = 300

function NavGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <SidebarGroup aria-label={label} className="py-1 group-data-[collapsible=icon]:px-3">
      <SidebarGroupContent>
        <SidebarMenu className="gap-0.5 group-data-[collapsible=icon]:items-center">{children}</SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}

function NavDivider() {
  return (
    <div className="shrink-0 px-2 py-1 group-data-[collapsible=icon]:px-3">
      <SidebarSeparator className="mx-0" />
    </div>
  )
}

function NavLink({
  to,
  label,
  hint,
  icon: Icon,
  leading,
  current,
  trailing,
  badge,
  onSelect,
  className,
  ...rest
}: {
  to: string
  label: string
  hint?: string
  icon?: LucideIcon
  leading?: ReactNode
  current: boolean
  trailing?: ReactNode
  badge?: ReactNode
  onSelect?: () => void
  className?: string
} & { [key: `data-${string}`]: string | undefined }) {
  const { closeDrawer } = useShell()
  const { state, isMobile } = useSidebar()
  const collapsed = state === 'collapsed' && !isMobile
  return (
    <SidebarMenuItem className="min-w-0">
      <SidebarMenuButton
        {...rest}
        isActive={current}
        tooltip={hint ?? label}
        className={cn(trailing ? 'pe-8' : undefined, className)}
        aria-current={current ? 'page' : undefined}
        aria-label={collapsed ? (hint ?? label) : undefined}
        title={collapsed ? undefined : (hint ?? label)}
        onClick={() => {
          onSelect?.()
          closeDrawer()
        }}
        render={<Link to={to} />}
      >
        {leading ?? (Icon ? <Icon aria-hidden="true" /> : null)}
        <span className={cn('min-w-0 truncate', !badge && 'flex-1')}>{label}</span>
        {badge}
      </SidebarMenuButton>
      {trailing ? <SidebarMenuBadge>{trailing}</SidebarMenuBadge> : null}
    </SidebarMenuItem>
  )
}

function parseId(value: string) {
  return value || null
}

function CollapseToggle() {
  const tx = useCopy(sidebarCopy)

  const { state, toggleSidebar, isMobile } = useSidebar()
  if (isMobile) return null
  const collapsed = state === 'collapsed'
  return (
    <SidebarMenu className="group-data-[collapsible=icon]:items-center">
      <SidebarMenuItem>
        <SidebarMenuButton
          tooltip={tx.expandSidebar}
          aria-label={collapsed ? tx.expandSidebar : tx.collapseSidebar}
          title={collapsed ? undefined : tx.collapseSidebar}
          data-sidebar-toggle
          className="text-muted-foreground"
          onClick={toggleSidebar}
        >
          {collapsed ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
          <span>{tx.collapse}</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

export function sidebarEntries(plugins: readonly PluginStatus[] | null) {
  return (plugins ?? []).filter((plugin) => plugin.sidebar === 'page' || (plugin.sidebar === 'panel' && plugin.panel))
}

function pluginLink(plugin: PluginStatus, conversation: SidebarConversation | null) {
  if (plugin.sidebar === 'page') return pagePath(plugin.pluginId, conversation?.projectId ?? null)
  if (!conversation) return null
  return panelUrl(conversationPath(conversation.projectId, conversation.threadId), '', {
    tab: plugin.pluginId,
    view: null,
  })
}

const PLUGIN_ROW = cn(MENU_ROW_CLASS, 'data-[menu-open=true]:bg-sidebar-accent')

function filesPanelPath(conversation: SidebarConversation) {
  return panelUrl(conversationPath(conversation.projectId, conversation.threadId), '', {
    tab: FILES_WINDOW,
    view: null,
  })
}

function filesLink(active: SidebarActive, conversation: SidebarConversation | null) {
  return active?.kind === 'conversation' ? filesPanelPath(active) : filesPath(conversation?.projectId ?? null)
}

function FilesItem({ active, conversation }: { active: SidebarActive; conversation: SidebarConversation | null }) {
  const tx = useCopy(sidebarCopy)
  const { showPanel } = useShell()
  const inConversation = active?.kind === 'conversation' ? active : null
  const to = filesLink(active, conversation)
  return (
    <NavLink
      to={to}
      label={tx.files}
      icon={FolderTree}
      current={active?.kind === 'files' || inConversation?.tab === FILES_WINDOW}
      onSelect={inConversation ? showPanel : undefined}
      className={PLUGIN_ROW}
      data-sidebar-item="files"
      {...{ [PLUGIN_MENU_ATTR]: FILES_WINDOW }}
    />
  )
}

function PluginItem({
  plugin,
  active,
  conversation,
}: {
  plugin: PluginStatus
  active: SidebarActive
  conversation: SidebarConversation | null
}) {
  const { showPanel } = useShell()
  const to = pluginLink(plugin, conversation)
  if (!to) return null
  const page = plugin.sidebar === 'page'
  return (
    <NavLink
      to={to}
      label={localized(plugin.name)}
      icon={pluginIcon(plugin.icon)}
      current={
        page
          ? active?.kind === 'page' && active.pluginId === plugin.pluginId
          : active?.kind === 'conversation' && active.tab === plugin.pluginId
      }
      onSelect={page ? undefined : showPanel}
      className={PLUGIN_ROW}
      data-sidebar-item={`plugin:${plugin.pluginId}`}
      {...{ [PLUGIN_MENU_ATTR]: plugin.pluginId }}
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
  conversation,
}: {
  menu: ItemMenuState<string>
  active: SidebarActive
  conversation: SidebarConversation | null
}) {
  const tx = useCopy(sidebarCopy)
  const { showPanel, closeDrawer } = useShell()
  const to = filesLink(active, conversation)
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

export function Sidebar({ active, conversation }: { active: SidebarActive; conversation: SidebarConversation | null }) {
  const tx = useCopy(sidebarCopy)

  const globals = useGlobalPlugins()
  const { state, isMobile, setOpenMobile } = useSidebar()
  const projectId = conversation?.projectId ?? null
  const { plugins } = useProjectEntry(projectId)
  useEffect(() => {
    if (projectId) knowProjectPlugins(projectId)
  }, [projectId])
  const projectItems = conversation ? sidebarEntries(plugins) : []
  const globalItems = sidebarEntries(globals).filter((plugin) => plugin.sidebar === 'page' || conversation)
  const pluginMenu = useItemMenu(PLUGIN_MENU_ATTR, parseId)
  const [pointerInside, setPointerInside] = useState(false)
  return (
    <TooltipProvider delay={HINT_DELAY_MS}>
      <SidebarRoot collapsible="icon" aria-label={tx.sidebar} data-sidebar-state={isMobile ? 'expanded' : state}>
        <SidebarHeader className="h-12 shrink-0 flex-row items-center gap-1 py-0 group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:px-3">
          <SidebarMenu className="min-w-0 flex-1">
            <SidebarMenuItem>
              <NewThreadButton active={active} />
            </SidebarMenuItem>
          </SidebarMenu>
          {isMobile ? (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={tx.closeMenu}
              title={tx.close}
              onClick={() => setOpenMobile(false)}
            >
              <X />
            </Button>
          ) : null}
        </SidebarHeader>
        <SidebarContent
          className="gap-0 pb-2"
          onPointerEnter={(event) => {
            if (event.pointerType === 'mouse') setPointerInside(true)
          }}
          onPointerLeave={() => setPointerInside(false)}
        >
          {projectItems.length ? (
            <>
              <NavGroup label={tx.projects}>
                {projectItems.map((plugin) => (
                  <PluginItem key={plugin.pluginId} plugin={plugin} active={active} conversation={conversation} />
                ))}
              </NavGroup>
              <NavDivider />
            </>
          ) : null}
          <NavGroup label={tx.console}>
            <NavLink
              to="/"
              label={tx.allProjects}
              icon={FolderKanban}
              current={active?.kind === 'projects'}
              data-sidebar-item="projects"
            />
            <FilesItem active={active} conversation={conversation} />
            {globalItems.map((plugin) => (
              <PluginItem key={plugin.pluginId} plugin={plugin} active={active} conversation={conversation} />
            ))}
            <NavLink
              to="/settings"
              label={tx.settings}
              icon={Settings}
              current={active?.kind === 'settings'}
              data-sidebar-item="settings"
            />
          </NavGroup>
          <NavDivider />
          <ThreadsSection active={active} pointerInside={pointerInside} />
        </SidebarContent>
        <SidebarFooter className="pb-3 group-data-[collapsible=icon]:px-3">
          <SidebarUploads />
          <CollapseToggle />
        </SidebarFooter>
        <ItemMenu menu={pluginMenu.menu} close={pluginMenu.close} attr={PLUGIN_MENU_ATTR}>
          {(shown) =>
            shown.target === FILES_WINDOW ? (
              <FilesMenuContent menu={shown} active={active} conversation={conversation} />
            ) : (
              <PluginMenuContent menu={shown} plugins={[...projectItems, ...globalItems]} conversation={conversation} />
            )
          }
        </ItemMenu>
      </SidebarRoot>
    </TooltipProvider>
  )
}
