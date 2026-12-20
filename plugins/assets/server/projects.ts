import { HOST_PROJECTS_PATH, type HostProject, HostProjects, PLUGIN_TOKEN_HEADER } from '@dfs/contracts'
import type { ProjectLabel } from '../shared/api.ts'

export const PROJECT_NAMES_TTL_MS = 15_000

function plain(text: string) {
  return text
    .replace(/[_\s-]+/g, ' ')
    .trim()
    .toLowerCase()
}

export function projectLabel(project: { name: HostProject['name']; title?: HostProject['title'] }): ProjectLabel {
  const title = project.title?.replace(/\s+/g, ' ').trim()
  if (!title || plain(title) === plain(project.name)) return { name: project.name, dir: null }
  return { name: title, dir: project.name }
}

export interface ProjectNamesOptions {
  hostUrl: string | null
  token: string | null
  fetch?: typeof fetch
  now?: () => number
  onLoaded?: (projectIds: ReadonlySet<string>, requestedAt: number) => void
}

export class ProjectNames {
  readonly #options: ProjectNamesOptions
  readonly #fetch: typeof fetch
  readonly #now: () => number
  #labels = new Map<string, ProjectLabel>()
  #dirs = new Map<string, string>()
  #known = false
  #loadedAt = 0
  #loading: Promise<void> | null = null

  constructor(options: ProjectNamesOptions) {
    this.#options = options
    this.#fetch = options.fetch ?? fetch
    this.#now = options.now ?? Date.now
  }

  async #fetchProjects() {
    const { hostUrl, token } = this.#options
    if (!hostUrl || !token) return null
    try {
      const res = await this.#fetch(`${hostUrl}${HOST_PROJECTS_PATH}`, {
        headers: { [PLUGIN_TOKEN_HEADER]: token },
        signal: AbortSignal.timeout(3000),
      })
      if (!res.ok) return null
      const parsed = HostProjects.safeParse(await res.json())
      return parsed.success ? parsed.data.projects : null
    } catch {
      return null
    }
  }

  async #load() {
    const requestedAt = this.#now()
    const projects = await this.#fetchProjects()
    this.#known = projects !== null
    if (!projects) return
    this.#labels = new Map(projects.map((project) => [project.id as string, projectLabel(project)]))
    this.#dirs = new Map(projects.flatMap((project) => (project.dir ? [[project.id as string, project.dir]] : [])))
    this.#loadedAt = this.#now()
    this.#options.onLoaded?.(new Set(this.#labels.keys()), requestedAt)
  }

  get known() {
    return this.#known
  }

  invalidate() {
    this.#loadedAt = 0
  }

  async refresh() {
    if (this.#now() - this.#loadedAt < PROJECT_NAMES_TTL_MS && this.#loadedAt > 0) return
    this.#loading ??= this.#load().finally(() => {
      this.#loading = null
    })
    await this.#loading
  }

  label(projectId: string | null) {
    return projectId ? (this.#labels.get(projectId) ?? null) : null
  }

  async dirOf(projectId: string) {
    await this.refresh()
    if (!this.#dirs.has(projectId)) {
      this.invalidate()
      await this.refresh()
    }
    return this.#dirs.get(projectId) ?? null
  }

  async lookup() {
    await this.refresh()
    return (projectId: string | null) => this.label(projectId)
  }

  ids() {
    return this.known ? [...this.#labels.keys()] : []
  }

  findByName(text: string) {
    const wanted = text.trim()
    const needle = wanted.toLowerCase()
    if (!needle) return []
    return [...this.#labels.entries()]
      .filter(
        ([id, label]) =>
          id === wanted || [label.name, label.dir].some((name) => name?.toLowerCase().includes(needle) ?? false),
      )
      .map(([id]) => id)
  }
}
