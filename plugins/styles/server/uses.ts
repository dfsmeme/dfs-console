import {
  copyOf,
  HOST_ITEM_USES_PATH,
  HOST_PROJECTS_PATH,
  HostItemUses,
  type HostProject,
  HostProjects,
  type UnansweredUses,
} from '@dfs/contracts'
import type { UsesResponse, UsingProject } from '../shared/api.ts'
import { usesCopy } from './copy/uses.ts'
import type { HostClient } from './host-client.ts'

export const USES_TIMEOUT_MS = 30_000
const STYLE_KIND = 'style'

type ProjectName = Pick<UsingProject, 'name' | 'dir'>

function plain(text: string) {
  return text
    .replace(/[_\s-]+/g, ' ')
    .trim()
    .toLowerCase()
}

export function projectName(project: HostProject): ProjectName {
  const title = project.title?.replace(/\s+/g, ' ').trim()
  if (!title || plain(title) === plain(project.name)) return { name: project.name, dir: null }
  return { name: title, dir: project.name }
}

export class StyleUses {
  readonly #host: Pick<HostClient, 'get' | 'post'>
  readonly #timeoutMs: number

  constructor(host: Pick<HostClient, 'get' | 'post'>, timeoutMs = USES_TIMEOUT_MS) {
    this.#host = host
    this.#timeoutMs = timeoutMs
  }

  async #ask(ids: readonly string[]): Promise<HostItemUses> {
    const unreachable: UnansweredUses = { plugin: 'console', name: copyOf(usesCopy).console, reason: 'failed' }
    try {
      const request = { kind: STYLE_KIND, ids }
      const res = await this.#host.post(HOST_ITEM_USES_PATH, request, AbortSignal.timeout(this.#timeoutMs))
      if (!res.ok) throw new Error(`status ${res.status}`)
      return HostItemUses.parse(await res.json())
    } catch {
      return { uses: [], unanswered: [unreachable] }
    }
  }

  async #names(): Promise<Map<string, ProjectName> | null> {
    try {
      const res = await this.#host.get(HOST_PROJECTS_PATH, { signal: AbortSignal.timeout(this.#timeoutMs) })
      if (!res.ok) return null
      const { projects } = HostProjects.parse(await res.json())
      return new Map(projects.map((project) => [project.id as string, projectName(project)]))
    } catch {
      return null
    }
  }

  async of(ids: readonly string[]): Promise<UsesResponse> {
    if (!ids.length) return { used: {}, unanswered: [], projectNamesKnown: true }
    const [{ uses, unanswered }, names] = await Promise.all([this.#ask(ids), this.#names()])
    const used: Record<string, UsingProject[]> = {}
    for (const { id, projectId, item } of uses) {
      const { name, dir } = names?.get(projectId) ?? { name: null, dir: null }
      const projects = used[id] ?? []
      if (projects.some((project) => project.id === projectId)) continue
      used[id] = [...projects, { id: projectId, name, dir, role: item.name }]
    }
    for (const projects of Object.values(used))
      projects.sort(
        (a, b) => Number(a.name === null) - Number(b.name === null) || (a.name ?? '').localeCompare(b.name ?? '', 'zh'),
      )
    return { used, unanswered, projectNamesKnown: names !== null }
  }
}
