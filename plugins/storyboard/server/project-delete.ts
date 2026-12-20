import { copyOf, type ProjectDeleteReport, type ProjectDeleteRequest, projectDeleteErrorReason } from '@dfs/contracts'
import { projectDeleteCopy } from './copy/project-delete.ts'
import type { Store } from './db.ts'

export const OTHER_PROJECT = (): string => copyOf(projectDeleteCopy).wrongProject

export function storyboardProjectDelete(
  store: Store | null,
  projectId: string | null,
  request: ProjectDeleteRequest,
): ProjectDeleteReport {
  const empty: ProjectDeleteReport = { blocked: null, deletes: [], keeps: [], failures: [] }
  if (!store || request.projectId !== projectId) return { ...empty, blocked: OTHER_PROJECT() }
  const panels = store.load()?.board.panels ?? []
  const deletes = panels.length ? [{ text: copyOf(projectDeleteCopy).panels(panels.length), items: [] }] : []
  if (request.action === 'check') return { ...empty, deletes }
  try {
    store.deleteProject()
  } catch (error) {
    return {
      ...empty,
      deletes,
      failures: [{ text: copyOf(projectDeleteCopy).notDeleted(projectDeleteErrorReason(error)), path: null }],
    }
  }
  return { ...empty, deletes }
}
