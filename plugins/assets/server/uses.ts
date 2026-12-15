import {
  copyOf,
  HOST_ITEM_USES_PATH,
  type HostItemUse,
  HostItemUses,
  type HostItemUsesRequest,
  ITEM_USES_LIMIT,
  type UnansweredUses,
} from '@dfs/contracts'
import type { AssetItemUse, AssetUsesResponse, ProjectUses } from '../shared/api.ts'
import { usesCopy } from './copy/uses.ts'
import type { HostClient } from './host-client.ts'
import { ASSET_ITEM } from './items.ts'
import type { ProjectNames } from './projects.ts'

export const USES_TIMEOUT_MS = 30_000
export const USED_FRESH_MS = 2_000

export interface UsedIds {
  ids: ReadonlySet<string>
  unanswered: UnansweredUses[]
}

export interface AssetUsesOptions {
  host: Pick<HostClient, 'post'>
  names: Pick<ProjectNames, 'lookup' | 'known'>
}

function unreachable(): UnansweredUses[] {
  return [{ plugin: 'console', name: copyOf(usesCopy).console, reason: 'failed' }]
}

export class AssetUses {
  readonly #options: AssetUsesOptions

  constructor(options: AssetUsesOptions) {
    this.#options = options
  }

  async #page(request: HostItemUsesRequest): Promise<HostItemUses> {
    try {
      const res = await this.#options.host.post(HOST_ITEM_USES_PATH, request, AbortSignal.timeout(USES_TIMEOUT_MS))
      if (!res.ok) {
        await res.body?.cancel()
        return { uses: [], unanswered: unreachable() }
      }
      return HostItemUses.parse(await res.json())
    } catch {
      return { uses: [], unanswered: unreachable() }
    }
  }

  async find(ids: readonly string[], except?: string): Promise<HostItemUses> {
    const uses: HostItemUse[] = []
    const unanswered = new Map<string, UnansweredUses>()
    for (let at = 0; at < ids.length; at += ITEM_USES_LIMIT) {
      const page = await this.#page({
        kind: ASSET_ITEM,
        ids: ids.slice(at, at + ITEM_USES_LIMIT),
        ...(except ? { except } : {}),
      })
      uses.push(...page.uses)
      for (const each of page.unanswered) unanswered.set(each.plugin, each)
    }
    return { uses, unanswered: [...unanswered.values()] }
  }

  #used: { asked: ReadonlySet<string>; at: number; answer: Promise<UsedIds> } | null = null

  used(ids: readonly string[]): Promise<UsedIds> {
    const last = this.#used
    if (last && Date.now() - last.at < USED_FRESH_MS && ids.every((id) => last.asked.has(id))) return last.answer
    const answer = this.find(ids).then(({ uses, unanswered }) => ({
      ids: new Set(uses.map((use) => use.id)),
      unanswered,
    }))
    const asked = { asked: new Set(ids), at: Date.now(), answer }
    this.#used = asked
    void answer.then(({ unanswered }) => {
      if (unanswered.length && this.#used === asked) this.#used = null
    })
    return answer
  }

  async inProject(projectId: string, ids: readonly string[]): Promise<ProjectUses> {
    const { uses, unanswered } = await this.find(ids)
    const used = new Set(uses.filter((use) => use.projectId === projectId).map((use) => use.id))
    return { ids: [...used], unanswered }
  }

  async view(ids: readonly string[]): Promise<AssetUsesResponse> {
    const [found, labelOf] = await Promise.all([this.find(ids), this.#options.names.lookup()])
    const uses = found.uses.map(({ id, projectId, plugin, kindName, item }): AssetItemUse => {
      const project = labelOf(projectId)
      return {
        assetId: id,
        projectId,
        projectName: project?.name ?? null,
        projectDir: project?.dir ?? null,
        plugin,
        kind: item.kind,
        kindName,
        itemId: item.id,
        code: item.code ?? null,
        name: item.name,
      }
    })
    const last = (use: AssetItemUse) => Number(use.projectName === null)
    return {
      uses: uses.sort((a, b) => last(a) - last(b) || (a.projectName ?? '').localeCompare(b.projectName ?? '', 'zh')),
      unanswered: found.unanswered,
      projectNamesKnown: this.#options.names.known,
    }
  }
}
