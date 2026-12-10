import type { ProjectSummary, ThreadSummary } from '../../../shared/api'

export interface ThreadGroup {
  project: ProjectSummary
  threads: ThreadSummary[]
  archived: ThreadSummary[]
  draft: boolean
}

export interface GroupDraft {
  projectId: string
  openedAt: number
}

function byActivity(a: ThreadSummary, b: ThreadSummary) {
  return b.updatedAt - a.updatedAt || b.createdAt - a.createdAt
}

export interface ThreadNode {
  thread: ThreadSummary
  children: ThreadNode[]
}

function byCreation(a: ThreadSummary, b: ThreadSummary) {
  return a.createdAt - b.createdAt
}

export function threadTree(threads: readonly ThreadSummary[]): ThreadNode[] {
  const listed = new Set(threads.map((thread) => thread.id))
  const children = new Map<string, ThreadSummary[]>()
  for (const thread of threads) {
    if (!thread.parentId || !listed.has(thread.parentId)) continue
    children.set(thread.parentId, [...(children.get(thread.parentId) ?? []), thread])
  }
  const node = (thread: ThreadSummary): ThreadNode => ({
    thread,
    children: [...(children.get(thread.id) ?? [])].sort(byCreation).map(node),
  })
  return threads.filter((thread) => !thread.parentId || !listed.has(thread.parentId)).map(node)
}

export function descendantsOf(node: ThreadNode): ThreadSummary[] {
  return node.children.flatMap((child) => [child.thread, ...descendantsOf(child)])
}

export function sidebarOrder(threads: readonly ThreadSummary[]) {
  const listed = threads.filter((thread) => !thread.archived).sort(byActivity)
  return [...listed.filter((thread) => thread.pinned), ...listed.filter((thread) => !thread.pinned)]
}

export function archivedOrder(threads: readonly ThreadSummary[]) {
  return threads.filter((thread) => thread.archived).sort(byActivity)
}

export function groupThreads(
  threads: readonly ThreadSummary[],
  projects: readonly ProjectSummary[],
  drafts: readonly GroupDraft[] = [],
): ThreadGroup[] {
  const byProject = new Map<string, ThreadSummary[]>()
  for (const thread of threads) {
    const list = byProject.get(thread.projectId) ?? []
    list.push(thread)
    byProject.set(thread.projectId, list)
  }
  const draftOpened = new Map(drafts.map((draft) => [draft.projectId, draft.openedAt]))
  return projects
    .filter((project) => byProject.has(project.id) || draftOpened.has(project.id))
    .map((project) => {
      const all = byProject.get(project.id) ?? []
      const opened = draftOpened.get(project.id)
      const activity = Math.max(opened ?? Number.NEGATIVE_INFINITY, ...all.map((thread) => thread.updatedAt))
      const group: ThreadGroup = {
        project,
        threads: sidebarOrder(all),
        archived: archivedOrder(all),
        draft: opened !== undefined,
      }
      return { group, activity }
    })
    .sort((a, b) => b.activity - a.activity)
    .map(({ group }) => group)
}

export function parseCollapsedGroups(raw: string | null): ReadonlySet<string> {
  try {
    const parsed: unknown = JSON.parse(raw ?? '[]')
    return new Set(Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === 'string') : [])
  } catch {
    return new Set()
  }
}

export function toggleCollapsedGroup(collapsed: ReadonlySet<string>, projectId: string) {
  const next = new Set(collapsed)
  if (next.has(projectId)) next.delete(projectId)
  else next.add(projectId)
  return next.size ? JSON.stringify([...next]) : null
}
