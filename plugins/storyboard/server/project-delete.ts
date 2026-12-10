import {
  copyOf,
  PROJECT_DELETE_HEADER,
  type ProjectDeleteReport,
  ProjectDeleteRequest,
  projectDeleteErrorReason,
  projectDeleteOnly,
} from '@dfs/contracts'
import type { Context } from 'hono'
import { projectDeleteCopy } from './copy/project-delete.ts'
import type { Store } from './db.ts'

export const OTHER_PROJECT = (): string => copyOf(projectDeleteCopy).wrongProject
const NO_CACHE = { 'Cache-Control': 'no-store' }

export function storyboardProjectDelete(
  store: Store | null,
  projectId: string | null,
  request: ProjectDeleteRequest,
): ProjectDeleteReport {
  const empty: ProjectDeleteReport = { blocked: null, deletes: [], keeps: [], failures: [] }
  if (!store || request.projectId !== projectId) return { ...empty, blocked: OTHER_PROJECT() }
  const panels = store.load()?.board.panels ?? []
  const shots = panels.reduce((sum, panel) => sum + panel.shots.length, 0)
  const deletes = panels.length
    ? [{ text: copyOf(projectDeleteCopy).panelsShots(panels.length, shots), items: [] }]
    : []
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

export function projectDeleteRoute(run: (request: ProjectDeleteRequest) => ProjectDeleteReport) {
  return async (c: Context) => {
    if (!c.req.header(PROJECT_DELETE_HEADER)) return c.json({ error: projectDeleteOnly }, 403)
    const parsed = ProjectDeleteRequest.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ error: copyOf(projectDeleteCopy).needAction }, 400)
    return c.json(run(parsed.data), 200, NO_CACHE)
  }
}
