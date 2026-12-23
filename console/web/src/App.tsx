import { PLUGIN_PROJECT_QUERY, parseRemoteRef } from '@dfs/contracts'
import { FileQuestion, FolderX, MessageSquareOff, MessageSquareX } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo } from 'react'
import { ProjectSlot } from '@/components/conversation-slot'
import { LoadingArea } from '@/components/empty-area'
import { MissingPage } from '@/components/missing-page'
import { NoThreadsPage } from '@/components/no-threads-page'
import { AgentInboxProvider } from '@/components/projects/agent-workspace'
import { ContentFrame, ShellFrame } from '@/components/shell/app-shell'
import type { SidebarActive } from '@/components/shell/sidebar'
import { forgetRemovedProjects } from '@/components/work-panel/use-work-panel'
import { useActivityPing } from '@/lib/activity'
import { useBuildUpdate } from '@/lib/build-update'
import { useCreatedNotices } from '@/lib/created-open'
import {
  type DeckTarget,
  draftOwner,
  dropProjects,
  dropThreads,
  projectGroups,
  slotMatches,
  useDeck,
  visitConversation,
} from '@/lib/deck'
import { dropKeptPages, leavePages, useKeptPages, visitPage } from '@/lib/kept-pages'
import { lastConversation } from '@/lib/last-conversation'
import { useOutsideAttention } from '@/lib/outside-attention'
import { wasDeletedHere } from '@/lib/project-delete'
import { refreshProjectList, useCachedProjectList, useProjectPresence } from '@/lib/projects'
import { navigate, usePathname, useSearch } from '@/lib/router'
import { parseRoute, projectEntry, TAB_QUERY } from '@/lib/routes'
import { latestThreadOf, useThreads } from '@/lib/threads'
import { viewParamsOf } from '@/lib/view-open'
import { FilesPage } from '@/pages/files-page'
import { LocalHistoryPage } from '@/pages/local-history-page'
import { PluginPage } from '@/pages/plugin-page'
import { ProjectsPage } from '@/pages/projects-page'
import { SettingsPage } from '@/pages/settings-page'
import { projectGoneMessage, threadGoneMessage } from '../../shared/thread-actions'
import { appCopy } from './copy/App'
import { useCopy } from './lib/language'

function ownerKeyFor(target: DeckTarget) {
  return target.threadId ?? draftOwner(target.projectId)
}

function Opening() {
  const copy = useCopy(appCopy)

  return (
    <ContentFrame crumbs={[{ label: copy.opening }]}>
      <LoadingArea title={copy.opening} />
    </ContentFrame>
  )
}

export function App() {
  const copy = useCopy(appCopy)

  const pathname = usePathname()
  const search = useSearch()
  const route = parseRoute(pathname, search)
  const { threads, history, gone, deletedProjects, projectGone } = useThreads()
  const deck = useDeck()
  const list = useCachedProjectList()
  const liveProject = (id: string) => !parseRemoteRef(id) || list?.projects.some((project) => project.id === id)
  const historical = route.kind === 'thread' ? history.find((item) => item.id === route.threadId) : null
  const entry =
    route.kind === 'project' && (route.threadId || (threads && (list || !parseRemoteRef(route.projectId))))
      ? projectEntry(
          route.projectId,
          route.threadId,
          latestThreadOf(threads, route.projectId) ??
            history.find((item) => item.projectId === route.projectId)?.id ??
            null,
          search,
        )
      : null
  const noThreads = route.kind === 'project' && threads !== null && entry === null ? route.projectId : null
  const draftPresence = useProjectPresence(route.kind === 'draft' ? route.projectId : noThreads)
  useCreatedNotices()
  useBuildUpdate()
  useActivityPing()
  useOutsideAttention(threads)

  useEffect(() => {
    refreshProjectList().catch(() => {})
  }, [])

  useLayoutEffect(() => {
    if (route.kind === 'redirect') navigate(route.to, { replace: true })
    else if (entry) navigate(entry, { replace: true })
  })

  useLayoutEffect(() => {
    if (gone.size) dropThreads(gone)
  }, [gone])

  useLayoutEffect(() => {
    if (deletedProjects.size) dropProjects(deletedProjects)
  }, [deletedProjects])

  useEffect(() => {
    if (deletedProjects.size && list) forgetRemovedProjects(new Set(list.projects.map((project) => project.id)))
  }, [deletedProjects, list])

  const routeProject =
    route.kind === 'draft' || route.kind === 'project'
      ? route.projectId
      : route.kind === 'thread'
        ? (projectGone.get(route.threadId) ?? null)
        : null
  const projectDeleted = routeProject !== null && deletedProjects.has(routeProject)
  const leaveDeleted = projectDeleted && wasDeletedHere(routeProject)

  useLayoutEffect(() => {
    if (leaveDeleted) navigate('/', { replace: true })
  }, [leaveDeleted])

  const goneThread = route.kind === 'thread' && gone.has(route.threadId)
  const threadProject =
    route.kind === 'thread' && !goneThread && !historical
      ? (deck.slots.find((slot) => slot.threadId === route.threadId && liveProject(slot.projectId))?.projectId ??
        threads?.find((thread) => thread.id === route.threadId)?.projectId ??
        null)
      : null
  const target: DeckTarget | null =
    route.kind === 'draft' && draftPresence === 'listed'
      ? { projectId: route.projectId, threadId: null }
      : route.kind === 'thread' && threadProject
        ? { projectId: threadProject, threadId: route.threadId }
        : null
  const targetProject = target?.projectId ?? null
  const targetThread = target?.threadId ?? null

  useLayoutEffect(() => {
    if (targetProject) visitConversation({ projectId: targetProject, threadId: targetThread }, ownerKeyFor)
  }, [targetProject, targetThread])

  const pages = useKeptPages()
  const pagePlugin = route.kind === 'page' ? route.pluginId : null
  const pageProject = new URLSearchParams(search).get(PLUGIN_PROJECT_QUERY)
  useLayoutEffect(() => {
    if (pagePlugin) visitPage({ pluginId: pagePlugin, projectId: pageProject }, viewParamsOf(location.search))
    else leavePages()
  }, [pagePlugin, pageProject])

  useEffect(() => {
    if (!list || !pages.length) return
    const known = new Set(list.projects.map((project) => project.id))
    dropKeptPages((page) => page.hiddenAt !== null && page.projectId !== null && !known.has(page.projectId))
  }, [list, pages])

  const current = target ? (deck.slots.find((slot) => slotMatches(slot, target)) ?? null) : null
  const groups = useMemo(() => projectGroups(deck), [deck])

  const front = deck.slots[0] ?? null
  const stored = front ? { projectId: front.projectId, threadId: front.threadId } : lastConversation()
  const storedGone =
    stored?.threadId != null &&
    (gone.has(stored.threadId) || (threads !== null && !threads.some((thread) => thread.id === stored.threadId)))
  const remembered =
    stored && list?.projects.some((project) => project.id === stored.projectId)
      ? storedGone
        ? { projectId: stored.projectId, threadId: null }
        : stored
      : null
  const conversation = noThreads
    ? { projectId: noThreads, threadId: null }
    : current
      ? { projectId: current.projectId, threadId: current.threadId }
      : remembered
  const active: SidebarActive =
    route.kind === 'projects'
      ? { kind: 'projects' }
      : route.kind === 'settings'
        ? { kind: 'settings' }
        : route.kind === 'page'
          ? { kind: 'page', pluginId: route.pluginId }
          : route.kind === 'files'
            ? { kind: 'files', projectId: route.projectId }
            : current
              ? {
                  kind: 'conversation',
                  projectId: current.projectId,
                  threadId: current.threadId,
                  tab: new URLSearchParams(search).get(TAB_QUERY),
                }
              : null

  let content: React.ReactNode = null
  if (route.kind === 'projects') content = <ProjectsPage />
  else if (route.kind === 'settings') content = <SettingsPage />
  else if (route.kind === 'page') content = null
  else if (route.kind === 'files') content = <FilesPage projectId={route.projectId} />
  else if (route.kind === 'notFound')
    content = <MissingPage title={copy.notFound} description={copy.notFoundDesc} icon={<FileQuestion />} />
  else if (projectDeleted)
    content = leaveDeleted ? (
      <Opening />
    ) : (
      <MissingPage title={projectGoneMessage()} description={copy.projectDeleted} icon={<FolderX />} />
    )
  else if (noThreads && draftPresence === 'listed') {
    const project = list?.projects.find((candidate) => candidate.id === noThreads)
    content = project ? <NoThreadsPage project={project} /> : <Opening />
  } else if ((route.kind === 'draft' || noThreads) && draftPresence === 'missing')
    content = <MissingPage title={copy.noProject} description={copy.noProjectDesc} icon={<FolderX />} />
  else if (goneThread)
    content = <MissingPage title={threadGoneMessage()} description={copy.threadDeleted} icon={<MessageSquareX />} />
  else if (historical) content = <LocalHistoryPage key={historical.id} session={historical} />
  else if (route.kind === 'thread' && threads && list && !threadProject)
    content = <MissingPage title={copy.noThread} description={copy.noThreadDesc} icon={<MessageSquareOff />} />
  else if (!current) content = <Opening />

  return (
    <AgentInboxProvider projectsPage={route.kind === 'projects'}>
      <ShellFrame active={active} conversation={conversation}>
        {groups
          .filter((group) => liveProject(group.projectId))
          .map((group) => (
            <ProjectSlot
              key={group.projectId}
              projectId={group.projectId}
              slots={group.slots}
              shownKey={current?.projectId === group.projectId ? current.key : group.recent}
              visible={current?.projectId === group.projectId}
            />
          ))}
        {[...pages]
          .sort((a, b) => a.key - b.key)
          .map((page) => (
            <PluginPage
              key={page.key}
              page={page}
              shown={page.hiddenAt === null && page.pluginId === pagePlugin && page.projectId === pageProject}
            />
          ))}
        {content}
      </ShellFrame>
    </AgentInboxProvider>
  )
}
