import {
  ASSET_API,
  ASSETS_PLUGIN_ID,
  AssetContent,
  copyOf,
  FileActionAnswer,
  HOST_PROJECTS_PATH,
  type HostProject,
  HostProjects,
  HostThread,
  hostThreadPath,
  PLUGIN_TOKEN_HEADER,
} from '@dfs/contracts'
import { HostCaller, type HostClientOptions, LibraryClient } from '@dfs/plugin-server/host-client'
import type { JobView } from '../shared/api.ts'
import { hostCopy } from './copy/host.ts'

const SAVE_LIMIT_MS = 5 * 60_000

export class Host {
  readonly #options: HostClientOptions
  readonly library: LibraryClient

  constructor(options: HostClientOptions) {
    this.#options = options
    this.library = new LibraryClient(options, () => copyOf(hostCopy).needConsole)
  }

  async projects(): Promise<HostProject[]> {
    const { hostUrl, token } = this.#options
    if (!hostUrl || !token) throw new Error(copyOf(hostCopy).needConsole)
    const res = await (this.#options.fetch ?? fetch)(`${hostUrl}${HOST_PROJECTS_PATH}`, {
      headers: { [PLUGIN_TOKEN_HEADER]: token },
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return HostProjects.parse(await res.json()).projects
  }

  async threadState(id: string): Promise<JobView['state']> {
    const { hostUrl, token } = this.#options
    if (!hostUrl || !token) return 'unknown'
    try {
      const res = await (this.#options.fetch ?? fetch)(`${hostUrl}${hostThreadPath(id)}`, {
        headers: { [PLUGIN_TOKEN_HEADER]: token },
        signal: AbortSignal.timeout(5000),
      })
      if (res.status === 404) return 'gone'
      return res.ok ? HostThread.parse(await res.json()).state : 'unknown'
    } catch {
      return 'unknown'
    }
  }

  async project(id: string) {
    return (await this.projects()).find((project) => project.id === id) ?? null
  }

  async saveRecording(projectId: string, relative: string, hash: string): Promise<string> {
    const copy = copyOf(hostCopy)
    const assets = new HostCaller(this.#options, ASSETS_PLUGIN_ID)
    const call = async (body: object) => {
      const answer = FileActionAnswer.parse(
        await assets.json('api/file-actions', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ projectId, call: { id: 'save', ...body } }),
        }),
      )
      if (answer.error) throw new Error(answer.error)
      return answer.job
    }
    let job = await call({ action: 'run', paths: [relative] })
    const until = Date.now() + SAVE_LIMIT_MS
    while (job && !job.ended && Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 300))
      job = await call({ action: 'progress', job: job.id })
    }
    const content = AssetContent.safeParse(await assets.json(ASSET_API.contentByHash(hash)).catch(() => null))
    if (content.success && content.data.asset) return content.data.asset.id
    throw new Error(copy.notSaved(job ? [job.title, ...job.lines].join(' ') : ''))
  }
}
