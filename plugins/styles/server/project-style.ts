import {
  copyOf,
  HOST_PROJECTS_PATH,
  HostProjects,
  isViewOwner,
  MainStyleChange,
  type MainStyleResult,
  type MainStyleState,
  ProjectId,
  STORYBOARD_MAIN_STYLE_PATH,
  STORYBOARD_PLUGIN_ID,
} from '@dfs/contracts'
import { Hono } from 'hono'
import type { ProjectStyleResponse } from '../shared/api.ts'
import { projectStyleCopy } from './copy/project-style.ts'
import type { HostClient } from './host-client.ts'
import { projectName } from './uses.ts'

const NO_CACHE = { 'Cache-Control': 'no-store' }
const TIMEOUT_MS = 30_000

function reasonOf(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

export class ProjectStyle {
  readonly #host: Pick<HostClient, 'get' | 'callPlugin'>

  constructor(host: Pick<HostClient, 'get' | 'callPlugin'>) {
    this.#host = host
  }

  #path(owner: string | null) {
    return owner ? `${STORYBOARD_MAIN_STYLE_PATH}?owner=${encodeURIComponent(owner)}` : STORYBOARD_MAIN_STYLE_PATH
  }

  async #name(projectId: string) {
    try {
      const res = await this.#host.get(HOST_PROJECTS_PATH, { signal: AbortSignal.timeout(TIMEOUT_MS) })
      if (!res.ok) return null
      const project = HostProjects.parse(await res.json()).projects.find(({ id }) => id === projectId)
      return project ? projectName(project) : null
    } catch {
      return null
    }
  }

  async read(projectId: string, owner: string | null): Promise<ProjectStyleResponse> {
    const copy = copyOf(projectStyleCopy)
    const [answer, name] = await Promise.all([
      this.#host
        .callPlugin(projectId, STORYBOARD_PLUGIN_ID, this.#path(owner), { signal: AbortSignal.timeout(TIMEOUT_MS) })
        .then(async (res) => (res.ok ? ((await res.json()) as MainStyleState) : new Error(`status ${res.status}`)))
        .catch((error: unknown) => new Error(reasonOf(error))),
      this.#name(projectId),
    ])
    if (answer instanceof Error) return { ok: false, error: copy.unread(answer.message), project: name }
    return { ok: true, state: answer, project: name }
  }

  async set(projectId: string, owner: string | null, change: MainStyleChange): Promise<MainStyleResult> {
    try {
      const res = await this.#host.callPlugin(projectId, STORYBOARD_PLUGIN_ID, this.#path(owner), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(change),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      if (!res.ok) throw new Error(`status ${res.status}`)
      return (await res.json()) as MainStyleResult
    } catch (error) {
      return { ok: false, conflict: false, error: copyOf(projectStyleCopy).unset(reasonOf(error)), state: null }
    }
  }
}

export function projectStyleRoutes(projectStyle: ProjectStyle) {
  const bad = () =>
    Response.json({ ok: false, error: copyOf(projectStyleCopy).badRequest }, { status: 400, headers: NO_CACHE })
  const placeOf = (query: (name: string) => string | undefined) => {
    const project = ProjectId.safeParse(query('project'))
    const owner = query('owner')
    if (!project.success) return null
    return { projectId: project.data as string, owner: isViewOwner(owner) ? (owner as string) : null }
  }
  return new Hono()
    .get('/project-style', async (c) => {
      const place = placeOf((name) => c.req.query(name))
      return place ? c.json(await projectStyle.read(place.projectId, place.owner), 200, NO_CACHE) : bad()
    })
    .post('/project-style', async (c) => {
      const place = placeOf((name) => c.req.query(name))
      const change = MainStyleChange.safeParse(await c.req.json().catch(() => null))
      if (!place || !change.success) return bad()
      return c.json(await projectStyle.set(place.projectId, place.owner, change.data), 200, NO_CACHE)
    })
}
