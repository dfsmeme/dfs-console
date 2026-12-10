import {
  copyOf,
  HOST_PROJECTS_PATH,
  type HostProject,
  HostProjects,
  STORYBOARD_PLUGIN_ID,
  STORYBOARD_STYLE_USES_PATH,
  StoryboardStyleUses,
} from '@dfs/contracts'
import type { ProjectRef, UsesResponse } from '../shared/api.ts'
import { usesCopy } from './copy/uses.ts'
import type { HostClient } from './host-client.ts'

export const USES_TIMEOUT_MS = 30_000
const AT_ONCE = 4

function plain(text: string) {
  return text
    .replace(/[_\s-]+/g, ' ')
    .trim()
    .toLowerCase()
}

export function projectRef(project: HostProject): ProjectRef {
  const title = project.title?.replace(/\s+/g, ' ').trim()
  if (!title || plain(title) === plain(project.name)) return { id: project.id, name: project.name, dir: null }
  return { id: project.id, name: title, dir: project.name }
}

function failure(error: Error) {
  if (error.name === 'TimeoutError') return copyOf(usesCopy).timeout
  return error.message
}

async function refusal(res: Response) {
  const body = (await res.json().catch(() => null)) as { error?: unknown } | null
  return new Error(typeof body?.error === 'string' && body.error ? body.error : copyOf(usesCopy).status(res.status))
}

export class StyleUses {
  readonly #host: Pick<HostClient, 'get' | 'callPlugin'>
  readonly #timeoutMs: number

  constructor(host: Pick<HostClient, 'get' | 'callPlugin'>, timeoutMs = USES_TIMEOUT_MS) {
    this.#host = host
    this.#timeoutMs = timeoutMs
  }

  async #projects() {
    const res = await this.#host.get(HOST_PROJECTS_PATH, { signal: AbortSignal.timeout(this.#timeoutMs) })
    if (!res.ok) throw await refusal(res)
    return HostProjects.parse(await res.json()).projects
  }

  async #stylesOf(project: HostProject) {
    const res = await this.#host.callPlugin(project.id, STORYBOARD_PLUGIN_ID, STORYBOARD_STYLE_USES_PATH, {
      signal: AbortSignal.timeout(this.#timeoutMs),
    })
    if (!res.ok) throw await refusal(res)
    const parsed = StoryboardStyleUses.safeParse(await res.json().catch(() => null))
    if (!parsed.success) throw new Error(copyOf(usesCopy).badResponse)
    return parsed.data.styles
  }

  async of(id: string): Promise<UsesResponse> {
    let projects: HostProject[]
    try {
      projects = await this.#projects()
    } catch (error) {
      return { ok: false, error: failure(error as Error) }
    }
    const answers: { project: ProjectRef; used: boolean; error: string | null }[] = []
    const queue = projects.entries()
    const worker = async () => {
      for (const [index, project] of queue) {
        const ref = projectRef(project)
        answers[index] = await this.#stylesOf(project).then(
          (styles) => ({ project: ref, used: styles.includes(id), error: null }),
          (error: Error) => ({ project: ref, used: false, error: failure(error) }),
        )
      }
    }
    await Promise.all(Array.from({ length: AT_ONCE }, worker))
    return {
      ok: true,
      used: answers.filter((answer) => answer.used).map((answer) => answer.project),
      unknown: answers.flatMap((answer) => (answer.error === null ? [] : [{ ...answer.project, error: answer.error }])),
    }
  }
}
