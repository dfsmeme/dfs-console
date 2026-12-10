import { copyOf, HOST_STAGES_PATH, HostStages } from '@dfs/contracts'
import type { StagesResponse } from '../shared/api.ts'
import { stagesCopy } from './copy/stages.ts'
import type { HostClient } from './host-client.ts'

export const STAGES_TTL_MS = 15_000

export class Stages {
  readonly #host: Pick<HostClient, 'get'>
  readonly #ttl: number
  readonly #now: () => number
  #cached: { at: number; answer: StagesResponse } | null = null

  constructor(host: Pick<HostClient, 'get'>, ttl = STAGES_TTL_MS, now: () => number = Date.now) {
    this.#host = host
    this.#ttl = ttl
    this.#now = now
  }

  async list(): Promise<StagesResponse> {
    if (this.#cached && this.#now() - this.#cached.at < this.#ttl) return this.#cached.answer
    let answer: StagesResponse
    try {
      const res = await this.#host.get(HOST_STAGES_PATH, { signal: AbortSignal.timeout(5000) })
      if (!res.ok) throw new Error(copyOf(stagesCopy).status(res.status))
      const parsed = HostStages.parse(await res.json())
      answer = {
        stages: parsed.stages.map(({ id, name, summary, pluginName }) => ({ id, name, summary, pluginName })),
        error: null,
      }
    } catch (error) {
      return {
        stages: this.#cached?.answer.stages ?? [],
        error: copyOf(stagesCopy).stagesFailed((error as Error).message),
      }
    }
    this.#cached = { at: this.#now(), answer }
    return answer
  }
}
