import { type BoardStyle, type HostProject, type InheritedStyle, idTime } from '@dfs/contracts'

export interface StyledBoard {
  projectId: string
  style: BoardStyle
}

export interface InheritedPick {
  style: BoardStyle
  from: InheritedStyle
}

export function shownProjectName(project: HostProject) {
  const title = project.title?.replace(/\s+/g, ' ').trim()
  return title || project.name
}

export function pickInheritedStyle(
  projectId: string,
  boards: readonly StyledBoard[],
  projects: readonly HostProject[] | null,
): InheritedPick | null {
  const created = idTime(projectId)
  if (created === null) return null
  const listed = projects ? new Map(projects.map((project) => [project.id as string, project])) : null
  let best: { board: StyledBoard; at: number } | null = null
  for (const board of boards) {
    const at = idTime(board.projectId)
    if (at === null || at >= created) continue
    if (listed && !listed.has(board.projectId)) continue
    if (!best || at > best.at) best = { board, at }
  }
  if (!best) return null
  const { main, noMain, styleIds } = best.board.style
  const project = listed?.get(best.board.projectId)
  return {
    style: { main, noMain: main === null && noMain, styleIds: styleIds.filter((id) => id !== main), notes: '' },
    from: { projectId: best.board.projectId, name: project ? shownProjectName(project) : null },
  }
}
