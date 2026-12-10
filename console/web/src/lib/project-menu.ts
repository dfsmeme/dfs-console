import { bothOf, copyOf, type LocalizedText, localized } from '@dfs/contracts'
import { projectMenuCopy } from '../copy/lib/project-menu'
import { type MenuEntry, menuEntry } from './context-menu'

export const GROUP_MENU_ATTR = 'data-group-menu'
export const PROJECT_MENU_ATTR = 'data-project-menu'

export type GroupMenuAction =
  | 'new-thread'
  | 'enter'
  | 'expand'
  | 'collapse'
  | 'show-archived'
  | 'hide-archived'
  | 'copy-path'
  | 'delete'

export const DELETE_PROJECT_LABEL = bothOf(projectMenuCopy, 'deleteProject')

const GROUP_LABELS: Record<GroupMenuAction, LocalizedText> = {
  'new-thread': bothOf(projectMenuCopy, 'newThread'),
  enter: bothOf(projectMenuCopy, 'enter'),
  expand: bothOf(projectMenuCopy, 'expand'),
  collapse: bothOf(projectMenuCopy, 'collapse'),
  'show-archived': bothOf(projectMenuCopy, 'showArchived'),
  'hide-archived': bothOf(projectMenuCopy, 'hideArchived'),
  'copy-path': bothOf(projectMenuCopy, 'copyPath'),
  delete: DELETE_PROJECT_LABEL,
}

export const DRAFT_KEEPS_OPEN = (): string => copyOf(projectMenuCopy).draftKeepsOpen

export interface GroupFacts {
  expanded: boolean
  pinnedOpen: boolean
  archived: number
  archivesOpen: boolean
}

function groupEntry(action: GroupMenuAction, disabled: string | null = null) {
  return menuEntry(action, localized(GROUP_LABELS[action]), disabled)
}

export function groupMenuModel(facts: GroupFacts): MenuEntry<GroupMenuAction>[][] {
  const view = [
    facts.expanded ? groupEntry('collapse', facts.pinnedOpen ? DRAFT_KEEPS_OPEN() : null) : groupEntry('expand'),
  ]
  if (facts.archived > 0)
    view.push(groupEntry(facts.expanded && facts.archivesOpen ? 'hide-archived' : 'show-archived'))
  return [[groupEntry('new-thread'), groupEntry('enter')], view, [groupEntry('copy-path')], [groupEntry('delete')]]
}

export type ProjectMenuAction = 'open' | 'open-tab' | 'new-thread' | 'copy-path' | 'remove' | 'delete'

const PROJECT_LABELS: Record<ProjectMenuAction, LocalizedText> = {
  open: bothOf(projectMenuCopy, 'open'),
  'open-tab': bothOf(projectMenuCopy, 'openTab'),
  'new-thread': bothOf(projectMenuCopy, 'newThread'),
  'copy-path': bothOf(projectMenuCopy, 'copyPath'),
  remove: bothOf(projectMenuCopy, 'remove'),
  delete: DELETE_PROJECT_LABEL,
}

export function projectMenuModel(project: { problem: string | null }): MenuEntry<ProjectMenuAction>[][] {
  const blocked = project.problem ? copyOf(projectMenuCopy).cantOpen(project.problem) : null
  const entry = (action: ProjectMenuAction, disabled: string | null = null) =>
    menuEntry(action, localized(PROJECT_LABELS[action]), disabled)
  return [
    [entry('open', blocked), entry('open-tab', blocked), entry('new-thread', blocked)],
    [entry('copy-path')],
    [entry('remove'), entry('delete')],
  ]
}
