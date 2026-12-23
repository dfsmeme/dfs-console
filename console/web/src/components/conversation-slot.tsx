import { errorParts, localized } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { cn } from '@dfs/ui/lib/utils'
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { ClimbPane } from '@/components/chat/climb-card'
import { ConversationProjectContext, ViewOwnerContext } from '@/components/chat/markdown'
import { MINI_CHAT_GAP } from '@/components/chat/mini-chat'
import { ChildThreadPane } from '@/components/child-thread-pane'
import { type ConversationActivity, ConversationPane, type MiniChatHost } from '@/components/conversation-pane'
import { AreaFailure, EmptyArea } from '@/components/empty-area'
import { FilesBrowser } from '@/components/files/files-browser'
import { TextFileView } from '@/components/files/text-file-view'
import { MobileBar, Workspace } from '@/components/shell/app-shell'
import { ChatToggle, PanelOpenButton } from '@/components/shell/chat-panel'
import { ProjectBadge } from '@/components/shell/project-badge'
import { ProjectMenu } from '@/components/shell/project-menu'
import { ShellContext, type ShellControls, useShell } from '@/components/shell/shell-context'
import { useViewOpen } from '@/components/use-view-open'
import { useWorkPanel, viewOfTab, type WorkPanelApi, type WorkView } from '@/components/work-panel/use-work-panel'
import { ViewBottomInsetContext } from '@/components/work-panel/view-insets'
import { tabLabel, WorkPanel } from '@/components/work-panel/work-panel'
import { api } from '@/lib/api'
import { THREAD_WINDOW_ICON, THREAD_WINDOW_KEY, THREAD_WINDOW_NAME } from '@/lib/child-threads'
import { CitationRegistryContext, CiteContext, citationRegistry } from '@/lib/citation'
import { CLIMB_WINDOW_ICON, CLIMB_WINDOW_KEY, CLIMB_WINDOW_NAME } from '@/lib/climbs'
import { ownerTabAction, registerCreatedHandler } from '@/lib/created-open'
import { type DeckSlot, settleConversation } from '@/lib/deck'
import {
  openGlobalPlugin,
  restartGlobalPlugin,
  retryGlobalPlugins,
  useGlobalPlugins,
  useGlobalPluginsError,
} from '@/lib/global-plugins'
import { rememberConversation } from '@/lib/last-conversation'
import { FILE_WINDOW_ICON, FILE_WINDOW_NAME, FILES_WINDOW_ICON, FILES_WINDOW_NAME } from '@/lib/project-files/open'
import { useViewBookmarks } from '@/lib/project-items'
import { markProjectPluginStarting, openProject, useProjectEntry, watchStartingPlugins } from '@/lib/project-plugins'
import { recordProjectSeen, useCachedProjectList } from '@/lib/projects'
import { Link, navigate } from '@/lib/router'
import { threadPath } from '@/lib/routes'
import { putThread, threadsActivity, useThreads } from '@/lib/threads'
import { joinWorkspace, leaveWorkspace, noteCite, showInWorkspace, workspaceOwner } from '@/lib/view-bridge'
import {
  activeTab,
  closeOtherTabs,
  closeTabsRight,
  expandedMode,
  type PanelState,
  restoreLabel,
  type TabLabel,
} from '@/lib/work-panel'
import { CONSOLE_MCP_NAME, type PluginStatus, THREAD_WINDOW, type ThreadSummary } from '../../../shared/api'
import { CLIMB_WINDOW } from '../../../shared/climbs'
import { FILE_WINDOW, FILE_WINDOW_KEY, FILES_WINDOW } from '../../../shared/project-files'
import { projectHint, projectLabel } from '../../../shared/project-title'
import { conversationSlotCopy } from '../copy/components/conversation-slot'
import { useCopy } from '../lib/language'
import { RemoteSessionBar } from './projects/remote-session-bar'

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

interface ConversationColumnProps {
  slot: DeckSlot
  shown: boolean
  workspace: string
  panel: WorkPanelApi
  projectLabel: string | null
  projectHint?: string
  threads: ThreadSummary[] | null
  threadsError: string | null
  mini: MiniChatHost | null
  cite: (() => void) | null
  headerEnd: ReactNode
  onActivity: (owner: string, activity: ConversationActivity) => void
}

function ConversationColumn({
  slot,
  shown,
  workspace,
  panel,
  projectLabel: label,
  projectHint: hint,
  threads,
  threadsError,
  mini,
  cite,
  headerEnd,
  onActivity,
}: ConversationColumnProps) {
  const { projectId, threadId, key: owner } = slot
  const shownRef = useRef(shown)
  shownRef.current = shown
  useLayoutEffect(() => joinWorkspace(owner, workspace), [owner, workspace])
  useEffect(() => {
    if (shown) rememberConversation({ projectId, threadId })
  }, [shown, projectId, threadId])

  const { open, add, select } = panel
  const focus = panel.focus
  const focusRef = useRef(focus)
  focusRef.current = focus
  useEffect(() => {
    if (threadId === null) return
    return registerCreatedHandler(threadId, (requests) => {
      for (const request of requests) {
        if (shownRef.current && !focusRef.current) open(request.tab, request.params, request.label)
        else {
          add(request.tab, request.params, request.label)
          if (shownRef.current) select(request.tab)
        }
      }
    })
  }, [threadId, open, add, select])

  const settle = useCallback(
    (thread: ThreadSummary) => {
      putThread(thread)
      settleConversation(owner, thread.id)
      if (!shownRef.current) return
      rememberConversation({ projectId, threadId: thread.id })
      navigate(threadPath(thread.id) + location.search, { replace: true })
    },
    [projectId, owner],
  )
  const reportActivity = useCallback(
    (activity: ConversationActivity) => onActivity(owner, activity),
    [onActivity, owner],
  )

  return (
    <div
      data-conversation={owner}
      data-thread={threadId ?? 'new'}
      data-visible={shown}
      inert={!shown}
      aria-hidden={shown ? undefined : true}
      className={cn('absolute inset-0 flex min-h-0 flex-col', !shown && 'pointer-events-none invisible')}
    >
      <ViewOwnerContext.Provider value={owner}>
        <CiteContext.Provider value={cite}>
          <ConversationPane
            projectId={projectId}
            projectLabel={label}
            projectHint={hint}
            threadId={threadId}
            owner={owner}
            visible={shown}
            threads={threads}
            threadsError={threadsError}
            onSettled={settle}
            onActivity={reportActivity}
            headerEnd={headerEnd}
            mini={mini}
          />
        </CiteContext.Provider>
      </ViewOwnerContext.Provider>
    </div>
  )
}

export function ProjectSlot({
  projectId,
  slots,
  shownKey,
  visible,
}: {
  projectId: string
  slots: readonly DeckSlot[]
  shownKey: string
  visible: boolean
}) {
  const copy = useCopy(conversationSlotCopy)

  const workspace = workspaceOwner(projectId)
  const shownSlot = slots.find((slot) => slot.key === shownKey) ?? slots[0] ?? null
  const shownOwner = shownSlot?.key ?? null
  const threadId = shownSlot?.threadId ?? null
  const outer = useShell()
  const { wide } = outer
  const entry = useProjectEntry(projectId)
  const globals = useGlobalPlugins()
  const globalsError = useGlobalPluginsError()
  const { threads, error: threadsError } = useThreads()
  const list = useCachedProjectList()
  const [activities, setActivities] = useState<Readonly<Record<string, ConversationActivity>>>({})
  const onActivity = useCallback(
    (owner: string, activity: ConversationActivity) =>
      setActivities((current) => (current[owner] === activity ? current : { ...current, [owner]: activity })),
    [],
  )
  const visibleRef = useRef(visible)
  visibleRef.current = visible

  useLayoutEffect(() => {
    if (shownOwner) showInWorkspace(workspace, shownOwner)
  }, [workspace, shownOwner])
  useEffect(() => () => leaveWorkspace(workspace), [workspace])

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
  const remote = summary?.remote ?? null
  const views = useMemo(() => {
    if (remote) return entry.plugins ? [threadWorkView(titleOf)] : null
    const listed = workViews(entry.plugins, globals)
    return listed ? [filesWorkView(), ...listed, threadWorkView(titleOf), climbWorkView(), fileWorkView()] : null
  }, [entry.plugins, globals, titleOf, remote])
  const panel = useWorkPanel({ projectId, ready: entry.error === null, visible, views })
  const { restarting, restart } = useRestart(projectId)
  const listError = views === null ? globalsError : null
  const retryList = useCallback(() => {
    retryGlobalPlugins()
    void openProject(projectId)
  }, [projectId])

  const mountedGlobals = [
    ...new Set(Object.keys(panel.mounted).flatMap((key) => viewOfTab(views, key)?.view.plugin ?? [])),
  ]
    .filter((plugin) => views?.find((view) => view.plugin === plugin)?.global)
    .join(' ')
  useEffect(() => {
    for (const key of mountedGlobals.split(' ').filter(Boolean)) void openGlobalPlugin(key).catch(() => {})
  }, [mountedGlobals])

  const { open, mode, setMode } = panel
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
      panelRestore: restoreLabel(panel.remembered),
      showPanel: () => {
        if (listError) retryList()
        setMode(expandedMode(mode))
        outer.showPanel()
      },
      setPanelMode: setMode,
    }),
    [outer, wide, mode, setMode, panel.remembered, listError, retryList],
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
  useViewOpen(workspace, projectId, entry.plugins, globals, openInPanel)
  useViewBookmarks(workspace, projectId)

  const miniShown = wide && mode === 'maximized' && entry.error === null
  const [miniSlot, setMiniSlot] = useState<HTMLDivElement | null>(null)
  const [bottomInset, setBottomInset] = useState(0)
  const mini = useMemo<MiniChatHost | null>(
    () => (miniShown && miniSlot ? { slot: miniSlot, onInset: setBottomInset } : null),
    [miniShown, miniSlot],
  )

  const tab = panel.state ? activeTab(panel.state) : null
  const [citations] = useState(citationRegistry)
  const registered = useSyncExternalStore(citations.subscribe, () => citations.get(visible ? tab : null))
  const cite = useMemo(
    () =>
      registered && shownOwner && tab
        ? () => {
            const request = registered()
            if (request) noteCite(shownOwner, tab, request)
          }
        : null,
    [registered, shownOwner, tab],
  )
  const tabName = tab ? tabLabel(tab, views, panel.state) : copy.workPanel
  const activity = shownOwner ? (activities[shownOwner] ?? 'idle') : 'idle'
  const combined = threadsActivity(projectThreads?.filter((thread) => thread.id === threadId) ?? null, activity)
  const project = projectName === null ? null : { id: projectId, name: projectName }

  return (
    <div
      data-project-slot={projectId}
      data-visible={visible}
      inert={!visible}
      aria-hidden={visible ? undefined : true}
      className={cn(
        'absolute inset-0 flex flex-col bg-background',
        !visible && 'pointer-events-none invisible w-(--workspace-width)',
      )}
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
        {remote && !entry.error ? (
          <RemoteSessionBar projectId={projectId} remote={remote} threadId={threadId} threads={projectThreads} />
        ) : null}
        {entry.error ? (
          <ProjectError message={entry.error} />
        ) : (
          <ConversationProjectContext.Provider value={projectId}>
            <Workspace
              chat={
                <div className="relative flex min-h-0 flex-1 flex-col">
                  {slots.map((slot) => (
                    <ConversationColumn
                      key={slot.key}
                      slot={slot}
                      shown={visible && slot.key === shownOwner}
                      workspace={workspace}
                      panel={panel}
                      projectLabel={label}
                      projectHint={hint}
                      threads={projectThreads}
                      threadsError={threadsError}
                      mini={slot.key === shownOwner ? mini : null}
                      cite={slot.key === shownOwner ? cite : null}
                      headerEnd={<PanelOpenButton />}
                      onActivity={onActivity}
                    />
                  ))}
                </div>
              }
              panel={
                <ViewOwnerContext.Provider value={workspace}>
                  <CitationRegistryContext.Provider value={citations}>
                    <ViewBottomInsetContext.Provider value={mini ? bottomInset : 0}>
                      <WorkPanel
                        panel={ownerPanel}
                        views={views}
                        projectId={projectId}
                        threadId={threadId}
                        owner={workspace}
                        visible={visible}
                        activity={combined}
                        restarting={restarting}
                        onRestart={restart}
                        listError={listError}
                        onRetryList={retryList}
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
                            owner={workspace}
                            threadId={threadId}
                            visible={shown}
                            delivery={delivery}
                          />
                        )}
                        renderTextFile={(path, shown) => (
                          <TextFileView projectId={projectId} path={path} owner={workspace} shown={shown} />
                        )}
                        renderThread={(child, shown) => (
                          <ChildThreadPane
                            projectId={projectId}
                            projectLabel={label}
                            threadId={child}
                            owner={workspace}
                            shown={shown}
                            threads={projectThreads}
                            threadsError={threadsError}
                          />
                        )}
                      />
                    </ViewBottomInsetContext.Provider>
                  </CitationRegistryContext.Provider>
                </ViewOwnerContext.Provider>
              }
            />
          </ConversationProjectContext.Provider>
        )}
      </ShellContext.Provider>
    </div>
  )
}
