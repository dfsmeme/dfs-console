import { copyOf } from '@dfs/contracts'
import { ErrorText } from '@dfs/ui/components/error-text'
import { Button } from '@dfs/ui/components/ui/button'
import { ContextMenuItem } from '@dfs/ui/components/ui/context-menu'
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from '@dfs/ui/components/ui/empty'
import { Input } from '@dfs/ui/components/ui/input'
import { Menu, MenuItem, MenuPopup, MenuTrigger } from '@dfs/ui/components/ui/menu'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@dfs/ui/components/ui/table'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { cn } from '@dfs/ui/lib/utils'
import {
  Copy,
  Ellipsis,
  ExternalLink,
  Filter,
  FolderKanban,
  FolderOpen,
  FolderPlus,
  type LucideIcon,
  SquarePen,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { EmptyArea, FailureArea, LoadingArea } from '@/components/empty-area'
import {
  copyWithToast,
  ItemMenu,
  ItemMenuGroups,
  type ItemMenuState,
  ItemMenuTitle,
  useItemMenu,
} from '@/components/item-menu'
import { AgentWorkspace } from '@/components/projects/agent-workspace'
import { LocalHistoryList } from '@/components/projects/local-history-list'
import { ProjectDrop } from '@/components/projects/project-assets'
import { RemoteProjects } from '@/components/projects/remote-projects'
import { ContentFrame } from '@/components/shell/app-shell'
import { ContentPage } from '@/components/shell/content-header'
import type { PageActionItem } from '@/components/shell/page-actions'
import { ProjectBadge } from '@/components/shell/project-badge'
import { useShowProjectThreads } from '@/components/shell/project-menu'
import { ThreadStatus } from '@/components/shell/thread-list'
import { forgetRemovedProjects } from '@/components/work-panel/use-work-panel'
import { useAttentionNow } from '@/lib/attention-clock'
import { formatRelative } from '@/lib/format'
import { ICON_SM_GHOST_AT_END } from '@/lib/ghost-edge'
import { WIDE_QUERY } from '@/lib/layout'
import { openDeleteProject } from '@/lib/project-delete'
import { PROJECT_MENU_ATTR, type ProjectMenuAction, projectMenuModel } from '@/lib/project-menu'
import { DIR_SHARE, type ProjectTableLayout, projectTableLayout, showsHeader } from '@/lib/project-table'
import { openAddProject, removeProject, setAddProjectDialog, useProjectList } from '@/lib/projects'
import { useRemote } from '@/lib/remote'
import { Link, navigate, useMediaQuery } from '@/lib/router'
import { draftPath, projectPath } from '@/lib/routes'
import { type ProjectThreadCount, projectThreadCounts } from '@/lib/thread-list'
import { useThreads } from '@/lib/threads'
import { useArmedConfirm } from '@/lib/use-armed-confirm'
import type { ProjectList, ProjectSummary } from '../../../shared/api'
import { tildePath } from '../../../shared/home-path'
import { projectHint, projectLabel, shownTitle } from '../../../shared/project-title'
import { projectsPageCopy } from '../copy/pages/projects-page'
import { useCopy } from '../lib/language'

function RowActions({ project, onRemoved }: { project: ProjectSummary; onRemoved: () => void }) {
  const tx = useCopy(projectsPageCopy)

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const confirm = useArmedConfirm<HTMLDivElement>(busy)

  const remove = () => {
    setBusy(true)
    setError(null)
    removeProject(project.id)
      .then(onRemoved)
      .catch((e: Error) => {
        setError(e.message)
        confirm.disarm()
      })
      .finally(() => setBusy(false))
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1">
      {error ? (
        <span className="order-last text-destructive-foreground text-xs leading-snug">
          <ErrorText text={error} />
        </span>
      ) : null}
      <Menu
        onOpenChange={(open) => {
          if (!open) confirm.disarm()
        }}
      >
        <MenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={tx.actionsOf(projectLabel(project))}
              title={tx.more}
              className={cn('text-muted-foreground', ICON_SM_GHOST_AT_END)}
            />
          }
        >
          <Ellipsis />
        </MenuTrigger>
        <MenuPopup align="end" className="w-60">
          <MenuItem
            ref={confirm.ref}
            variant="destructive"
            closeOnClick={false}
            disabled={busy}
            onClick={confirm.armed ? remove : confirm.arm}
            className="items-start"
            data-confirm-remove={confirm.armed ? '' : undefined}
          >
            {busy ? <Spinner className="mt-0.5" /> : <Trash2 className="mt-0.5" />}
            <span className="flex min-w-0 flex-col gap-0.5 py-0.5">
              <span className="tabular-nums">
                {busy ? tx.removing : confirm.armed ? confirm.label(tx.confirmRemove) : tx.remove}
              </span>
            </span>
          </MenuItem>
        </MenuPopup>
      </Menu>
    </div>
  )
}

function ProjectRow({
  project,
  home,
  layout,
  threads,
  onRemoved,
}: {
  project: ProjectSummary
  home: string | null
  layout: ProjectTableLayout
  threads: ProjectThreadCount | undefined
  onRemoved: () => void
}) {
  const tx = useCopy(projectsPageCopy)

  const dir = tildePath(project.dir, home)
  const label = projectLabel(project)
  const titled = shownTitle(project) !== null
  const opened = project.openedAt ? formatRelative(project.openedAt) : tx.neverOpened
  return (
    <TableRow
      data-project={project.id}
      {...{ [PROJECT_MENU_ATTR]: project.id }}
      className="[-webkit-touch-callout:none] pointer-coarse:select-none data-[menu-open=true]:bg-[color-mix(in_srgb,var(--background),var(--color-black)_4%)] dark:data-[menu-open=true]:bg-[color-mix(in_srgb,var(--background),var(--color-white)_4%)]"
    >
      <TableCell className="max-w-0 py-3 ps-4 pe-3 leading-normal">
        <div className="flex min-w-0 items-center gap-3">
          {project.problem ? (
            <span className="flex size-7 shrink-0 items-center justify-center">
              <TriangleAlert className="size-4 text-warning" />
            </span>
          ) : (
            <ProjectBadge project={project} className="size-7 rounded-[6px] text-[10px]" />
          )}
          <div className="min-w-0 flex-1">
            {project.problem ? (
              <span className="block truncate text-muted-foreground" title={projectHint(project)}>
                {label}
              </span>
            ) : (
              <span className="flex min-w-0 flex-wrap items-baseline gap-x-2" title={projectHint(project)}>
                <Link
                  to={projectPath(project.id)}
                  className="min-w-0 max-w-full truncate rounded-sm font-medium text-foreground underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  data-project-label
                >
                  {label}
                </Link>
                {titled && layout.dir ? (
                  <span className="min-w-0 max-w-full truncate text-muted-foreground text-xs" data-project-dir-name>
                    {project.name}
                  </span>
                ) : null}
              </span>
            )}
            {layout.dir ? null : (
              <span className="flex min-w-0 gap-1.5 text-muted-foreground text-xs" data-project-line="dir">
                <span
                  className={cn('min-w-0 truncate', project.problem && 'text-warning-foreground')}
                  title={project.problem ?? dir}
                >
                  {project.problem ?? dir}
                </span>
                {layout.opened ? null : <span className="shrink-0">· {opened}</span>}
              </span>
            )}
          </div>
        </div>
      </TableCell>
      {layout.dir ? (
        <TableCell className="max-w-0 px-3 py-3 leading-normal">
          <span
            className={cn('block truncate', project.problem ? 'text-warning-foreground' : 'text-muted-foreground')}
            title={project.problem ?? dir}
          >
            {project.problem ?? dir}
          </span>
        </TableCell>
      ) : null}
      {layout.threads ? (
        <TableCell className="px-3 py-3 text-muted-foreground tabular-nums leading-normal" data-project-threads>
          <ThreadCount threads={threads} />
        </TableCell>
      ) : null}
      {layout.opened ? (
        <TableCell className="px-3 py-3 text-muted-foreground leading-normal">{opened}</TableCell>
      ) : null}
      <TableCell className="py-3 ps-3 pe-4 leading-normal whitespace-normal">
        <RowActions project={project} onRemoved={onRemoved} />
      </TableCell>
    </TableRow>
  )
}

function ThreadCount({ threads }: { threads: ProjectThreadCount | undefined }) {
  if (!threads?.count && !threads?.urgent) return <span aria-hidden="true">—</span>
  return (
    <span className="flex items-center gap-1.5">
      <span>{threads.count}</span>
      {threads.urgent ? (
        <>
          <span aria-hidden="true">·</span>
          <ThreadStatus kind={threads.urgent} />
          <span>{threads.urgentCount}</span>
        </>
      ) : null}
    </span>
  )
}

const PROJECT_MENU_ICONS: Record<ProjectMenuAction, LucideIcon> = {
  open: FolderOpen,
  'open-tab': ExternalLink,
  'new-thread': SquarePen,
  'only-project': Filter,
  'copy-path': Copy,
  remove: Trash2,
  delete: Trash2,
}

const PROJECT_DESTRUCTIVE: ReadonlySet<ProjectMenuAction> = new Set(['delete'])

function parseProject(value: string) {
  return value || null
}

function RemoveMenuItem({ project, onRemoved }: { project: ProjectSummary; onRemoved: () => void }) {
  const tx = useCopy(projectsPageCopy)

  const [busy, setBusy] = useState(false)
  const confirm = useArmedConfirm<HTMLDivElement>(busy)
  const remove = () => {
    setBusy(true)
    removeProject(project.id)
      .then(onRemoved)
      .catch((e: Error) => {
        confirm.disarm()
        toastManager.add({ title: tx.removeFailed, description: e.message, type: 'error' })
      })
      .finally(() => setBusy(false))
  }
  return (
    <ContextMenuItem
      ref={confirm.ref}
      variant="destructive"
      closeOnClick={false}
      disabled={busy}
      onClick={confirm.armed ? remove : confirm.arm}
      className="items-start"
      data-menu-item="remove"
      data-confirm-remove={confirm.armed ? '' : undefined}
    >
      {busy ? <Spinner className="mt-0.5" /> : <Trash2 className="mt-0.5" />}
      <span className="flex min-w-0 flex-col gap-0.5 py-0.5">
        <span className="tabular-nums">
          {busy ? tx.removing : confirm.armed ? confirm.label(tx.confirmRemove) : tx.remove}
        </span>
      </span>
    </ContextMenuItem>
  )
}

function ProjectMenuContent({
  menu,
  list,
  onRemoved,
}: {
  menu: ItemMenuState<string>
  list: ProjectList
  onRemoved: () => void
}) {
  const tx = useCopy(projectsPageCopy)

  const showThreads = useShowProjectThreads()
  const project = list.projects.find((candidate) => candidate.id === menu.target)
  if (!project) return null
  const run = (action: ProjectMenuAction) => {
    if (action === 'open') navigate(projectPath(project.id))
    else if (action === 'new-thread') navigate(draftPath(project.id))
    else if (action === 'only-project') showThreads(project.id)
    else if (action === 'copy-path') copyWithToast(project.dir, tx.projectPath)
    else if (action === 'delete') openDeleteProject(project.id)
  }
  return (
    <>
      <ItemMenuTitle title={projectLabel(project)} full={projectHint(project)} />
      <ItemMenuGroups
        groups={projectMenuModel(project)}
        openedBy={menu.openedBy}
        icons={PROJECT_MENU_ICONS}
        destructive={PROJECT_DESTRUCTIVE}
        hrefOf={(action) => (action === 'open-tab' ? projectPath(project.id) : null)}
        custom={(entry) =>
          entry.action === 'remove' ? <RemoveMenuItem project={project} onRemoved={onRemoved} /> : null
        }
        onRun={run}
      />
    </>
  )
}

function EmptyProjects() {
  const tx = useCopy(projectsPageCopy)

  return (
    <EmptyArea>
      <Empty data-empty-projects>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FolderKanban />
          </EmptyMedia>
          <EmptyTitle className="font-semibold text-lg leading-7">{tx.noProjects}</EmptyTitle>
        </EmptyHeader>
        <EmptyContent>
          <ProjectActions className="w-full justify-center" />
        </EmptyContent>
      </Empty>
    </EmptyArea>
  )
}

function projectActions(): PageActionItem[] {
  return [
    {
      id: 'browse',
      label: copyOf(projectsPageCopy).addExisting,
      icon: <FolderOpen />,
      onClick: () => openAddProject('browse'),
    },
    {
      id: 'new',
      label: copyOf(projectsPageCopy).newProject,
      icon: <FolderPlus />,
      primary: true,
      onClick: () => openAddProject('new'),
    },
  ]
}

function ProjectActions({ className }: { className?: string }) {
  const tx = useCopy(projectsPageCopy)

  return (
    <div className={cn('flex flex-wrap gap-2', className)}>
      <Button variant="outline" size="lg" className="max-sm:flex-1" onClick={() => openAddProject('browse')}>
        <FolderOpen />
        {tx.addExistingBtn}
      </Button>
      <Button size="lg" className="max-sm:flex-1" onClick={() => openAddProject('new')}>
        <FolderPlus />
        {tx.newProjectBtn}
      </Button>
    </div>
  )
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState<number | null>(null)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    setWidth(element.clientWidth)
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return [ref, width] as const
}

function ProjectsTable({ list, onRemoved }: { list: ProjectList; onRemoved: () => void }) {
  const tx = useCopy(projectsPageCopy)

  const wide = useMediaQuery(WIDE_QUERY)
  const [box, width] = useWidth<HTMLDivElement>()
  const layout = projectTableLayout(width, !wide)
  const { threads } = useThreads()
  const now = useAttentionNow(threads)
  const counts = useMemo(() => projectThreadCounts(threads, now), [threads, now])
  const { menu, close } = useItemMenu(PROJECT_MENU_ATTR, parseProject)
  return (
    <div ref={box} className="max-w-300" data-projects-box>
      <ItemMenu menu={menu} close={close} attr={PROJECT_MENU_ATTR}>
        {(shown) => (
          <ProjectMenuContent
            menu={shown}
            list={list}
            onRemoved={() => {
              close()
              onRemoved()
            }}
          />
        )}
      </ItemMenu>
      <Table className="table-fixed" data-projects-table>
        <colgroup>
          <col />
          {layout.dir ? <col style={{ width: `${DIR_SHARE * 100}%` }} /> : null}
          {layout.threads ? <col className="w-24" /> : null}
          {layout.opened ? <col className="w-32" /> : null}
          <col className="w-28" />
        </colgroup>
        {showsHeader(layout) ? (
          <TableHeader>
            <TableRow className="hover:bg-transparent!">
              <TableHead scope="col" className="ps-4">
                {tx.name}
              </TableHead>
              {layout.dir ? (
                <TableHead scope="col" className="px-3">
                  {tx.folder}
                </TableHead>
              ) : null}
              {layout.threads ? (
                <TableHead scope="col" className="px-3">
                  {tx.threads}
                </TableHead>
              ) : null}
              {layout.opened ? (
                <TableHead scope="col" className="px-3">
                  {tx.lastOpened}
                </TableHead>
              ) : null}
              <TableHead scope="col">
                <span className="sr-only">{tx.actions}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
        ) : null}
        <TableBody>
          {list.projects
            .filter((project) => !project.remote)
            .map((project) => (
              <ProjectRow
                key={project.id}
                project={project}
                home={list.home}
                layout={layout}
                threads={counts.get(project.id)}
                onRemoved={onRemoved}
              />
            ))}
        </TableBody>
      </Table>
    </div>
  )
}

export function ProjectsPage() {
  const tx = useCopy(projectsPageCopy)

  const { list, error, refresh } = useProjectList()
  const remote = useRemote()
  const [query, setQuery] = useState('')
  const term = query.trim().toLowerCase()
  const filtered = list && {
    ...list,
    projects: list.projects.filter((project) =>
      [project.name, project.title, project.id, project.dir, project.remote?.fingerprint].some((value) =>
        value?.toLowerCase().includes(term),
      ),
    ),
  }
  const { history } = useThreads()
  const search = history.length ? tx.searchHistory : tx.search
  const matches = history.filter((thread) =>
    [thread.title, thread.projectId].some((text) => text.toLowerCase().includes(term)),
  )
  const empty = list !== null && !list.projects.length && !history.length
  const showActions = list === null ? error !== null : !empty
  useEffect(() => {
    if (list) forgetRemovedProjects(new Set(list.projects.map((known) => known.id)))
  }, [list])

  const errorLine = error ? (
    <p className="px-4 pt-4 text-destructive-foreground">
      <ErrorText text={error} />
    </p>
  ) : null

  return (
    <ContentFrame crumbs={[{ label: tx.allProjects }]} actions={showActions ? projectActions() : []}>
      <ContentPage title={tx.allProjects}>
        <ProjectDrop page onDrop={(dropped) => setAddProjectDialog({ open: true, view: 'new', dropped })}>
          {list && !empty ? (
            <div className="px-4 pt-4 pb-3">
              <Input
                type="search"
                className="max-w-sm"
                value={query}
                onChange={(event) => setQuery(event.currentTarget.value)}
                placeholder={search}
                aria-label={search}
                data-project-search
              />
            </div>
          ) : null}
          {list && list.projects.length > 0 ? <AgentWorkspace projects={list.projects} remote={remote} /> : null}
          {list === null ? (
            <div className="flex h-full min-h-0 flex-col">
              {error === null ? (
                <LoadingArea title={tx.loading} data-projects-loading />
              ) : (
                <FailureArea title={tx.loadFailed} error={error} onRetry={refresh} />
              )}
            </div>
          ) : empty ? (
            <div className="flex h-full min-h-0 flex-col">
              {errorLine}
              <EmptyProjects />
              <RemoteProjects remote={remote} />
            </div>
          ) : (
            <>
              {errorLine}
              {filtered?.projects.some((project) => !project.remote) ? (
                <ProjectsTable list={filtered} onRemoved={refresh} />
              ) : null}
              {filtered && !filtered.projects.length && !matches.length ? (
                <p className="px-4 text-muted-foreground text-sm">{tx.noMatch}</p>
              ) : null}
              <RemoteProjects remote={remote} term={term} />
              <LocalHistoryList sessions={matches} />
            </>
          )}
        </ProjectDrop>
      </ContentPage>
    </ContentFrame>
  )
}
