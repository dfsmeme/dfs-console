import { bothOf, copyOf, type LocalizedText, localized } from '@dfs/contracts'
import { projectMenuCopy } from '../copy/lib/project-menu'
import { type MenuEntry, menuEntry } from './context-menu'

export const PROJECT_MENU_ATTR = 'data-project-menu'

export const DELETE_PROJECT_LABEL = bothOf(projectMenuCopy, 'deleteProject')

export type ProjectMenuAction = 'open' | 'open-tab' | 'new-thread' | 'only-project' | 'copy-path' | 'remove' | 'delete'

const PROJECT_LABELS: Record<ProjectMenuAction, LocalizedText> = {
  open: bothOf(projectMenuCopy, 'open'),
  'open-tab': bothOf(projectMenuCopy, 'openTab'),
  'new-thread': bothOf(projectMenuCopy, 'newThread'),
  'only-project': bothOf(projectMenuCopy, 'onlyProject'),
  'copy-path': bothOf(projectMenuCopy, 'copyPath'),
  remove: bothOf(projectMenuCopy, 'remove'),
  delete: DELETE_PROJECT_LABEL,
}

export function projectMenuModel(project: { problem: string | null }): MenuEntry<ProjectMenuAction>[][] {
  const blocked = project.problem ? copyOf(projectMenuCopy).cantOpen(project.problem) : null
  const entry = (action: ProjectMenuAction, disabled: string | null = null) =>
    menuEntry(action, localized(PROJECT_LABELS[action]), disabled)
  return [
    [entry('open', blocked), entry('open-tab', blocked), entry('new-thread', blocked), entry('only-project')],
    [entry('copy-path')],
    [entry('remove'), entry('delete')],
  ]
}
