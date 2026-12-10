import { copyOf } from '@dfs/contracts'
import type { ViewState } from '@/lib/view-state'
import type { AssetList } from '../../../shared/api'
import { projectText } from '../../../shared/project-text'
import { projectScopeCopy } from '../copy/library/project-scope'
import { projectHint, projectTitle } from './project-name'

export const THIS_PROJECT = '__this__'
export const ALL_PROJECTS = '__all__'

export interface ProjectScopeOption {
  value: string
  label: string
  detail: string | null
  named: boolean
  hint: string
  count: number | null
}

export function projectScopeValue(state: ViewState) {
  if (state.project && state.scope === 'project') return THIS_PROJECT
  return state.filterProject ?? ALL_PROJECTS
}

export function projectScopeOptions(
  list: Pick<AssetList, 'projects' | 'libraryTotal' | 'currentProject' | 'projectNamesKnown'> | null,
  state: ViewState,
) {
  const projects = list?.projects ?? []
  const current = state.project
  const countOf = (id: string) => projects.find((project) => project.id === id)?.count ?? 0
  const known = list?.currentProject?.id === current ? list.currentProject : null
  const currentName = known?.name ?? null
  const head: ProjectScopeOption[] = current
    ? [
        {
          value: THIS_PROJECT,
          label: copyOf(projectScopeCopy).thisProject,
          detail: currentName,
          named: currentName !== null,
          hint: currentName
            ? copyOf(projectScopeCopy).thisProjectName(projectHint(currentName, known?.dir ?? null))
            : copyOf(projectScopeCopy).thisProject,
          count: list ? countOf(current) : null,
        },
      ]
    : []
  head.push({
    value: ALL_PROJECTS,
    label: copyOf(projectScopeCopy).allProjects,
    detail: null,
    named: false,
    hint: copyOf(projectScopeCopy).allProjects,
    count: list?.libraryTotal ?? null,
  })
  const namesKnown = list?.projectNamesKnown ?? false
  const others = projects
    .filter((project) => (project.count > 0 || project.id === state.filterProject) && project.id !== current)
    .map((project) => ({
      value: project.id,
      label: projectText(project.name, namesKnown),
      detail: null,
      named: false,
      hint: projectTitle(project.name, project.dir, namesKnown),
      count: project.count,
    }))
  return { head, others }
}

export function projectScopeSelected(options: ReturnType<typeof projectScopeOptions>, value: string) {
  const known = [...options.head, ...options.others].find((option) => option.value === value)
  return (
    known ?? {
      value,
      label: copyOf(projectScopeCopy).someProject,
      detail: null,
      named: false,
      hint: copyOf(projectScopeCopy).someProject,
      count: null,
    }
  )
}

export function projectScopeChange(value: string, state: ViewState): Partial<ViewState> | null {
  if (value === THIS_PROJECT || (state.project !== null && value === state.project)) {
    return state.project ? { scope: 'project', filterProject: null } : null
  }
  if (value === ALL_PROJECTS) return { scope: 'all', filterProject: null }
  return value ? { scope: 'all', filterProject: value } : null
}
