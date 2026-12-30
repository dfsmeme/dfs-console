import {
  HOST_PROJECT_NONE,
  type HostItemUse,
  type HostItemUses,
  type HostItemUsesRequest,
  ItemUses as ItemUsesAnswer,
  type ItemUsesRequest,
  LocalizedText,
  PLUGIN_TOKEN_HEADER,
  type PluginId,
  PROJECT_ITEMS_CHANGED_EVENT,
  type ProjectId,
  pluginBase,
  type UnansweredUses,
  USED_ITEMS_CHANGED_EVENT,
} from '@dfs/contracts'
import { z } from 'zod'
import type { Database } from '../db.ts'
import { isGlobal, type PluginHost, type PluginTarget } from '../plugins/host.ts'
import type { Projects } from '../projects.ts'

export const USES_TIMEOUT_MS = 10_000
export const USES_LIMIT_MS = 25_000
const KNOWN_KEY = 'itemUses.plugins'

type UsesHost = Pick<
  PluginHost,
  'plugins' | 'ensureStarted' | 'acquire' | 'launchDeleteOnly' | 'runningProjects' | 'notify'
>
type Plugin = UsesHost['plugins'][number]

const KnownPlugins = z.record(z.string(), z.object({ name: LocalizedText, kinds: z.array(z.string()) }))

export interface ItemUsesOptions {
  db: Database
  host: UsesHost
  projects: Pick<Projects, 'list'>
  timeoutMs?: number
  limitMs?: number
}

export class ItemUses {
  readonly #options: ItemUsesOptions

  constructor(options: ItemUsesOptions) {
    this.#options = options
    this.#remember()
  }

  #known(): z.infer<typeof KnownPlugins> {
    const row = this.#options.db.prepare('SELECT value FROM preferences WHERE key = ?').get(KNOWN_KEY) as
      | { value: string }
      | undefined
    const parsed = KnownPlugins.safeParse(row ? JSON.parse(row.value) : {})
    return parsed.success ? parsed.data : {}
  }

  #remember() {
    const known = this.#known()
    for (const { manifest } of this.#options.host.plugins) {
      if (manifest.items?.uses) known[manifest.id] = { name: manifest.name, kinds: manifest.items.uses.kinds }
      else delete known[manifest.id]
    }
    this.#options.db
      .prepare(
        'INSERT INTO preferences (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
      )
      .run(KNOWN_KEY, JSON.stringify(known))
  }

  #users(kind: string) {
    const orderOf = (plugin: Plugin) => plugin.manifest.workspace?.order ?? Number.MAX_SAFE_INTEGER
    return this.#options.host.plugins
      .filter((plugin) => plugin.manifest.items?.uses?.kinds.includes(kind))
      .sort((a, b) => orderOf(a) - orderOf(b))
  }

  #missing(kind: string): UnansweredUses[] {
    const installed = new Set<string>(this.#options.host.plugins.map((plugin) => plugin.manifest.id))
    return Object.entries(this.#known())
      .filter(([id, plugin]) => !installed.has(id) && plugin.kinds.includes(kind))
      .map(([id, { name }]) => ({ plugin: id, name, reason: 'missing' }))
  }

  async #post(plugin: Plugin, projectId: string | null, target: PluginTarget, request: ItemUsesRequest) {
    const { manifest } = plugin
    const res = await fetch(
      `http://127.0.0.1:${target.port}${pluginBase(projectId, manifest.id)}${manifest.items?.uses?.path}`,
      {
        method: 'POST',
        headers: { [PLUGIN_TOKEN_HEADER]: target.token, 'content-type': 'application/json' },
        body: JSON.stringify(request),
        signal: AbortSignal.timeout(this.#options.timeoutMs ?? USES_TIMEOUT_MS),
      },
    )
    if (!res.ok) {
      await res.body?.cancel()
      throw new Error(`status ${res.status}`)
    }
    return ItemUsesAnswer.parse(await res.json()).uses
  }

  async #askInstance(plugin: Plugin, projectId: string | null, request: ItemUsesRequest) {
    const status = await this.#options.host.ensureStarted(projectId, plugin.manifest.id)
    const target = status?.state === 'running' ? this.#options.host.acquire(projectId, plugin.manifest.id) : undefined
    if (!target) throw new Error(status?.reason ?? 'not running')
    return this.#post(plugin, projectId, target, request)
  }

  async #askApart(plugin: Plugin, request: ItemUsesRequest) {
    const launched = await this.#options.host.launchDeleteOnly(HOST_PROJECT_NONE, plugin.manifest.id, '')
    if (!launched.ok) throw new Error(launched.reason)
    try {
      return await this.#post(plugin, HOST_PROJECT_NONE, launched.target, request)
    } finally {
      await launched.stop()
    }
  }

  async #askAll(plugin: Plugin, request: ItemUsesRequest, except: string | undefined) {
    const { host } = this.#options
    const running = host.runningProjects(plugin.manifest.id).find((id) => id !== except)
    const projectId =
      running ?? this.#options.projects.list().find(({ id, problem }) => id !== except && problem === null)?.id
    if (projectId !== undefined)
      try {
        return await this.#askInstance(plugin, projectId, request)
      } catch {}
    return this.#askApart(plugin, request)
  }

  async #askEach(plugin: Plugin, request: ItemUsesRequest, except: string | undefined) {
    const projects = this.#options.projects.list().filter(({ id }) => id !== except)
    const answers = await Promise.all(projects.map(({ id }) => this.#askInstance(plugin, id, request)))
    return answers.flat()
  }

  async #ask(plugin: Plugin, { kind, ids, except }: HostItemUsesRequest): Promise<HostItemUse[]> {
    const { manifest } = plugin
    const request: ItemUsesRequest = { kind, ids }
    const asked = isGlobal(plugin)
      ? this.#askInstance(plugin, null, request)
      : manifest.items?.uses?.projects === 'own'
        ? this.#askEach(plugin, request, except)
        : this.#askAll(plugin, request, except)
    let timer: NodeJS.Timeout | undefined
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), this.#options.limitMs ?? USES_LIMIT_MS)
    })
    const uses = await Promise.race([asked, late]).finally(() => clearTimeout(timer))
    const wanted = new Set(ids)
    return uses.flatMap((use) => {
      if (use.projectId === except || !wanted.has(use.id)) return []
      const kindName = manifest.items?.kinds.find((each) => each.id === use.item.kind)?.name ?? manifest.name
      return [{ ...use, plugin: manifest.id, kindName }]
    })
  }

  async of(request: HostItemUsesRequest): Promise<HostItemUses> {
    const answer: HostItemUses = { uses: [], unanswered: this.#missing(request.kind) }
    if (!request.ids.length) return { uses: [], unanswered: [] }
    const users = this.#users(request.kind)
    const results = await Promise.all(
      users.map((plugin) =>
        this.#ask(plugin, request).catch((error: Error) => {
          console.error(`item uses: ${plugin.manifest.id}: ${error.message}`)
          return null
        }),
      ),
    )
    results.forEach((uses, at) => {
      const plugin = users[at]
      if (uses) answer.uses.push(...uses)
      else if (plugin)
        answer.unanswered.push({ plugin: plugin.manifest.id, name: plugin.manifest.name, reason: 'failed' })
    })
    return answer
  }

  async changed(pluginId: string, projectId: string | null) {
    const { host } = this.#options
    const followers = new Set<string>(
      projectId === null
        ? []
        : host.plugins
            .filter((plugin) => plugin.manifest.events?.items.some((id) => id === pluginId))
            .map((plugin) => plugin.manifest.id),
    )
    const told = followers.size
      ? host.notify(
          {
            type: PROJECT_ITEMS_CHANGED_EVENT,
            projectId: projectId as ProjectId,
            plugin: pluginId as PluginId,
          },
          (id, of) => of === projectId && followers.has(id),
        )
      : null
    const changed = host.plugins.find((plugin) => plugin.manifest.id === pluginId)
    const kinds = (changed?.manifest.items?.kinds ?? []).map((kind) => kind.id)
    const users = new Set<string>(kinds.flatMap((kind) => this.#users(kind).map((plugin) => plugin.manifest.id)))
    if (users.size) await host.notify({ type: USED_ITEMS_CHANGED_EVENT, kinds }, (id) => users.has(id))
    await told
  }
}
