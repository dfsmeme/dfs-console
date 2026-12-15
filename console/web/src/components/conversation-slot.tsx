import { errorParts, localized } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { cn } from '@dfs/ui/lib/utils'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ClimbPane } from '@/components/chat/climb-card'
import { ConversationProjectContext, ViewOwnerContext } from '@/components/chat/markdown'
import { MINI_CHAT_GAP } from '@/components/chat/mini-chat'
import { ChildThreadPane } from '@/components/child-thread-pane'
import { type ConversationActivity, ConversationPane, type MiniChatHost } from '@/components/conversation-pane'
import { AreaFailure, EmptyArea } from '@/components/empty-area'
import { FilesBrowser } from '@/components/files/files-browser'
import { TextFileView } from '@/components/files/text-file-view'
import { MobileBar, useDocumentTitle, Workspace } from '@/components/shell/app-shell'
import { ChatToggle, PanelOpenButton } from '@/components/shell/chat-panel'
import { ProjectBadge } from '@/components/shell/project-badge'
import { ProjectMenu } from '@/components/shell/project-menu'
import { ShellContext, type ShellControls, useShell } from '@/components/shell/shell-context'
import { useViewOpen } from '@/components/use-view-open'
import {
  settleDraftMemory,
  useWorkPanel,
  viewOfTab,
  type WorkPanelApi,
  type WorkView,
} from '@/components/work-panel/use-work-panel'
import { ViewBottomInsetContext } from '@/components/work-panel/view-insets'
import { tabLabel, WorkPanel } from '@/components/work-panel/work-panel'
import { api } from '@/lib/api'
import { THREAD_WINDOW_ICON, THREAD_WINDOW_KEY, THREAD_WINDOW_NAME } from '@/lib/child-threads'
import { CitationRegistryContext, CiteContext, citationRegistry } from '@/lib/citation'
import { CLIMB_WINDOW_ICON, CLIMB_WINDOW_KEY, CLIMB_WINDOW_NAME } from '@/lib/climbs'
import { ownerTabAction, registerCreatedHandler } from '@/lib/created-open'
import { type DeckSlot, settleConversation } from '@/lib/deck'
import { openGlobalPlugin, restartGlobalPlugin, useGlobalPlugins } from '@/lib/global-plugins'
import { rememberConversation } from '@/lib/last-conversation'
import { FILE_WINDOW_ICON, FILE_WINDOW_NAME, FILES_WINDOW_ICON, FILES_WINDOW_NAME } from '@/lib/project-files/open'
import { useViewBookmarks } from '@/lib/project-items'
import { markProjectPluginStarting, openProject, useProjectEntry, watchStartingPlugins } from '@/lib/project-plugins'
import { recordProjectSeen, useCachedProjectList } from '@/lib/projects'
import { Link, navigate } from '@/lib/router'
import { threadPath } from '@/lib/routes'
import { switcherTitle } from '@/lib/thread-switcher'
import { shortTitle } from '@/lib/thread-title'
import { putThread, threadsActivity, useThreads } from '@/lib/threads'
import {
  activeTab,
  closeOtherTabs,
  closeTabsRight,
  expandedMode,
  type PanelState,
  type TabLabel,
} from '@/lib/work-panel'
import { CONSOLE_MCP_NAME, type PluginStatus, THREAD_WINDOW, type ThreadSummary } from '../../../shared/api'
import { CLIMB_WINDOW } from '../../../shared/climbs'
import { FILE_WINDOW, FILE_WINDOW_KEY, FILES_WINDOW } from '../../../shared/project-files'
import { projectHint, projectLabel } from '../../../shared/project-title'
import { conversationSlotCopy } from '../copy/components/conversation-slot'
import { useCopy } from '../lib/language'

export function workViews(
  plugins: readonly PluginStatus[] | null,
  globals: readonly PluginStatus[] | null,
): WorkView[] | null {
  if (!plugins || !globals) return null
  return [...plugins, ...globals]
    .filter((status) => status.panel)
    .flatMap((status) =>
      status.windows.map((window) => ({
        key: window.id,
        plugin: status.pluginId,
        name: window.name,
        icon: window.icon,
        opensFiles: window.files !== null,
        global: status.scope === 'global',
        windowKey: window.key,
        newTab: window.newTab,
        viewUrl: window.viewUrl,
        status,
      })),
    )
}

function climbWorkView(): WorkView {
  return {
    key: CLIMB_WINDOW,
    plugin: CONSOLE_MCP_NAME,
    name: CLIMB_WINDOW_NAME,
    icon: CLIMB_WINDOW_ICON,
    opensFiles: false,
    global: false,
    windowKey: CLIMB_WINDOW_KEY,
    newTab: false,
    viewUrl: '',
    status: undefined,
  }
}

function filesWorkView(): WorkView {
  return {
    key: FILES_WINDOW,
    plugin: CONSOLE_MCP_NAME,
    name: FILES_WINDOW_NAME,
    icon: FILES_WINDOW_ICON,
    opensFiles: false,
    global: false,
    windowKey: null,
    newTab: true,
    viewUrl: '',
    status: undefined,
  }
}

function fileWorkView(): WorkView {
  return {
    key: FILE_WINDOW,
    plugin: CONSOLE_MCP_NAME,
    name: FILE_WINDOW_NAME,
    icon: FILE_WINDOW_ICON,
    opensFiles: false,
    global: false,
    windowKey: FILE_WINDOW_KEY,
    newTab: false,
    viewUrl: '',
    status: undefined,
  }
}

function threadWorkView(titleOf: (threadId: string) => string | null): WorkView {
  return {
    key: THREAD_WINDOW,
    plugin: CONSOLE_MCP_NAME,
    name: THREAD_WINDOW_NAME,
    icon: THREAD_WINDOW_ICON,
    opensFiles: false,
    global: false,
    windowKey: THREAD_WINDOW_KEY,
    newTab: false,
    viewUrl: '',
    status: undefined,
    keyTitle: titleOf,
  }
}

function noteClosed(threadId: string | null, state: PanelState | null, update: (state: PanelState) => PanelState) {
  if (!state) return
  const kept = update(state).tabs
  for (const tab of state.tabs)
    if (!kept.includes(tab)) ownerTabAction(threadId, { kind: 'close', tab, active: state.active })
}

function useRestart(projectId: string) {
  const [restarting, setRestarting] = useState<ReadonlySet<string>>(new Set())
  const restart = useCallback(
    (view: WorkView) => {
      const done = () =>
        setRestarting((current) => {
          const next = new Set(current)
          next.delete(view.plugin)
          return next
        })
      setRestarting((current) => new Set(current).add(view.plugin))
      if (view.global) {
        restartGlobalPlugin(view.plugin)
          .catch(() => {})
          .finally(done)
        return
      }
      markProjectPluginStarting(projectId, view.plugin)
      api<PluginStatus>(`/api/projects/${encodeURIComponent(projectId)}/plugins/${view.plugin}/restart`, {
        method: 'POST',
      })
        .catch(() => {})
        .finally(done)
    },
    [projectId],
  )
  return { restarting, restart }
}

function ProjectError({ message }: { message: string }) {
  const copy = useCopy(conversationSlotCopy)

  const reason = errorParts(message)
  return (
    <EmptyArea>
      <AreaFailure data-project-error title={copy.cantOpen} message={reason.message} detail={reason.detail}>
        <Button variant="outline" size="lg" render={<Link to="/" />}>
          {copy.backToProjects}
        </Button>
      </AreaFailure>
    </EmptyArea>
  )
}

export function ConversationSlot({ slot, visible }: { slot: DeckSlot; visible: boolean }) {
  const copy = useCopy(conversationSlotCopy)

  const { projectId, threadId, key: owner } = slot
  const outer = useShell()
  const { wide } = outer
  const entry = useProjectEntry(projectId)
  const globals = useGlobalPlugins()
  const { threads, error: threadsError } = useThreads()
  const list = useCachedProjectList()
  const [activity, setActivity] = useState<ConversationActivity>('idle')
  const visibleRef = useRef(visible)
  visibleRef.current = visible

  const starting = entry.plugins?.some((plugin) => plugin.state === 'starting')
  useEffect(() => {
    if (visible && starting) return watchStartingPlugins(projectId)
  }, [visible, starting, projectId])

  useEffect(() => {
    if (!visible) return
    void openProject(projectId)
    return () => {
      void recordProjectSeen(projectId)
    }
  }, [visible, projectId])
  useEffect(() => {
    if (visible) rememberConversation({ projectId, threadId })
  }, [visible, projectId, threadId])

  const projectThreads = useMemo(
    () => threads?.filter((thread) => thread.projectId === projectId) ?? null,
    [threads, projectId],
  )
  const summary = list?.projects.find((project) => project.id === projectId)
  const projectName = entry.project?.name ?? summary?.name ?? null
  const named = projectName === null ? null : { name: projectName, title: summary?.title ?? null }
  const label = named ? projectLabel(named) : null
  const hint = named ? projectHint(named) : undefined
  const titleOf = useCallback((id: string) => threads?.find((thread) => thread.id === id)?.title ?? null, [threads])
  const views = useMemo(() => {
    const listed = workViews(entry.plugins, globals)
    return listed ? [filesWorkView(), ...listed, threadWorkView(titleOf), climbWorkView(), fileWorkView()] : null
  }, [entry.plugins, globals, titleOf])
  const panel = useWorkPanel({
    projectId,
    threadId,
    owner,
    ready: entry.error === null,
    visible,
    views,
  })
  const { restarting, restart } = useRestart(projectId)

  const mountedGlobals = [
    ...new Set(Object.keys(panel.mounted).flatMap((key) => viewOfTab(views, key)?.view.plugin ?? [])),
  ]
    .filter((plugin) => views?.find((view) => view.plugin === plugin)?.global)
    .join(' ')
  useEffect(() => {
    for (const key of mountedGlobals.split(' ').filter(Boolean)) void openGlobalPlugin(key).catch(() => {})
  }, [mountedGlobals])

  const { open, mode, setMode } = panel
  useEffect(() => {
    if (threadId === null) return
    return registerCreatedHandler(threadId, (requests) => {
      for (const request of requests) open(request.tab, request.params, request.label)
    })
  }, [threadId, open])
  const active = panel.state?.active ?? null
  const ownerPanel = useMemo<WorkPanelApi>(
    () => ({
      ...panel,
      open: (key, params, label) => {
        if (active !== null) ownerTabAction(threadId, { kind: 'open', tab: key, active })
        panel.open(key, params, label)
      },
      openNew: () => {
        ownerTabAction(threadId, { kind: 'new-tab' })
        panel.openNew()
      },
      select: (key) => {
        if (active !== null) ownerTabAction(threadId, { kind: 'select', tab: key, active })
        panel.select(key)
      },
      close: (key) => {
        if (active !== null) ownerTabAction(threadId, { kind: 'close', tab: key, active })
        panel.close(key)
      },
      closeOthers: (key) => {
        noteClosed(threadId, panel.state, (state) => closeOtherTabs(state, key))
        panel.closeOthers(key)
      },
      closeRight: (key) => {
        noteClosed(threadId, panel.state, (state) => closeTabsRight(state, key))
        panel.closeRight(key)
      },
    }),
    [panel, active, threadId],
  )
  const shell = useMemo<ShellControls>(
    () => ({
      ...outer,
      chatShown: wide ? mode !== 'maximized' : outer.chatShown,
      showChat: (shown) => {
        if (!shown) setMode(expandedMode(mode))
        if (!wide) outer.showChat(shown)
        else if (shown && mode === 'maximized') setMode('split')
      },
      panelShown: wide ? mode !== 'collapsed' : outer.panelShown,
      panelMode: mode,
      showPanel: () => {
        setMode(expandedMode(mode))
        outer.showPanel()
      },
      setPanelMode: setMode,
    }),
    [outer, wide, mode, setMode],
  )
  const { showPanel } = shell
  const openInPanel = useCallback(
    (tab: string, params: string, label: TabLabel | null) => {
      if (active !== null) ownerTabAction(threadId, { kind: 'open', tab, active })
      open(tab, params || null, label)
      if (visibleRef.current) showPanel()
    },
    [open, showPanel, active, threadId],
  )
  useViewOpen(owner, projectId, entry.plugins, globals, openInPanel)

  const settle = useCallback(
    (thread: ThreadSummary) => {
      putThread(thread)
      settleDraftMemory(projectId, owner, thread.id)
      settleConversation(owner, thread.id)
      if (!visibleRef.current) return
      rememberConversation({ projectId, threadId: thread.id })
      navigate(threadPath(thread.id) + location.search, { replace: true })
    },
    [projectId, owner],
  )

  useViewBookmarks(owner, projectId)

  const miniShown = wide && mode === 'maximized' && entry.error === null
  const [miniSlot, setMiniSlot] = useState<HTMLDivElement | null>(null)
  const [bottomInset, setBottomInset] = useState(0)
  const mini = useMemo<MiniChatHost | null>(
    () => (miniShown && miniSlot ? { slot: miniSlot, onInset: setBottomInset } : null),
    [miniShown, miniSlot],
  )

  const title = switcherTitle(projectThreads, threadId)
  const tab = panel.state ? activeTab(panel.state) : null
  const [citations] = useState(citationRegistry)
  const cite = useSyncExternalStore(citations.subscribe, () => citations.get(visible ? tab : null))
  const tabName = tab ? tabLabel(tab, views, panel.state) : copy.workPanel
  useDocumentTitle([label ?? copy.opening, shortTitle(title)], visible)
  const combined = threadsActivity(projectThreads?.filter((thread) => thread.id === threadId) ?? null, activity)
  const project = projectName === null ? null : { id: projectId, name: projectName }

  return (
    <div
      data-conversation={owner}
      data-thread={threadId ?? 'new'}
      data-visible={visible}
      inert={!visible}
      aria-hidden={visible ? undefined : true}
      className={cn('absolute inset-0 flex flex-col bg-background', !visible && 'pointer-events-none invisible')}
    >
      <ShellContext.Provider value={shell}>
        {wide ? null : (
          <MobileBar
            title={label ? '' : copy.opening}
            hint={hint}
            leading={
              label ? (
                <ProjectMenu projectId={projectId} label={label} hint={hint} className="text-foreground" />
              ) : (
                <ProjectBadge project={project} className="size-6 rounded-md text-[10px]" />
              )
            }
            end={entry.error ? null : <ChatToggle activity={combined} contentLabel={localized(tabName)} />}
          />
        )}
        {entry.error ? (
          <ProjectError message={entry.error} />
        ) : (
          <ViewOwnerContext.Provider value={owner}>
            <ConversationProjectContext.Provider value={projectId}>
              <Workspace
                chat={
                  <CiteContext.Provider value={cite}>
                    <ConversationPane
                      projectId={projectId}
                      projectLabel={label}
                      projectHint={hint}
                      threadId={threadId}
                      owner={owner}
                      visible={visible}
                      threads={projectThreads}
                      threadsError={threadsError}
                      onSettled={settle}
                      onActivity={setActivity}
                      headerEnd={<PanelOpenButton />}
                      mini={mini}
                    />
                  </CiteContext.Provider>
                }
                panel={
                  <CitationRegistryContext.Provider value={citations}>
                    <ViewBottomInsetContext.Provider value={mini ? bottomInset : 0}>
                      <WorkPanel
                        panel={ownerPanel}
                        views={views}
                        projectId={projectId}
                        threadId={threadId}
                        owner={owner}
                        visible={visible}
                        activity={combined}
                        restarting={restarting}
                        onRestart={restart}
                        overlay={
                          miniShown ? (
                            <div
                              ref={setMiniSlot}
                              data-mini-chat-slot
                              style={{ containerType: 'size', paddingBottom: MINI_CHAT_GAP }}
                              className="pointer-events-none absolute inset-0 z-[2] flex justify-center px-4"
                            />
                          ) : null
                        }
                        renderClimb={(climbId) => <ClimbPane id={climbId} />}
                        renderFiles={(delivery, shown) => (
                          <FilesBrowser
                            projectId={projectId}
                            mode="panel"
                            owner={owner}
                            threadId={threadId}
                            visible={shown}
                            delivery={delivery}
                          />
                        )}
                        renderTextFile={(path, shown) => (
                          <TextFileView projectId={projectId} path={path} owner={owner} shown={shown} />
                        )}
                        renderThread={(child, shown) => (
                          <ChildThreadPane
                            projectId={projectId}
                            projectLabel={label}
                            threadId={child}
                            owner={owner}
                            shown={shown}
                            threads={projectThreads}
                            threadsError={threadsError}
                          />
                        )}
                      />
                    </ViewBottomInsetContext.Provider>
                  </CitationRegistryContext.Provider>
                }
              />
            </ConversationProjectContext.Provider>
          </ViewOwnerContext.Provider>
        )}
      </ShellContext.Provider>
    </div>
  )
}
