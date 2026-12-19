import {
  type CitationSource,
  copyOf,
  type ItemKindCount,
  type ItemRef,
  itemKindOf,
  itemRank,
  itemSource,
  type LocalizedText,
  localized,
  type ProjectItem,
  type ProjectItemKind,
  sourceKey,
  windowPlugin,
} from '@dfs/contracts'
import type { ConsoleEvent } from '../../shared/api.ts'
import {
  BOOKMARKS_LIMIT,
  type Bookmark,
  type BookmarkState,
  type CiteItemResponse,
  itemKindId,
  type ProjectItemInfo,
  type ProjectItemKindInfo,
  type ProjectItemsResponse,
  type SetBookmarkResponse,
  type StoredItem,
} from '../../shared/items.ts'
import { FILES_WINDOW } from '../../shared/project-files.ts'
import { itemsCopy } from '../copy/items.ts'
import type { Projects } from '../projects.ts'
import { type Bookmarks, BookmarksFull, type StoredBookmark } from './bookmarks.ts'
import { FILE_KIND, FileItems, fileName, movedFileSource } from './file-items.ts'
import type { Answer, ItemsPlugin, PluginItems } from './plugin-items.ts'

export interface ProjectItemsOptions {
  bookmarks: Bookmarks
  projects: Pick<Projects, 'resolve'>
  plugins: PluginItems
  publish: (event: ConsoleEvent) => void
  files?: FileItems
}

interface Registered {
  window: string
  kind: ProjectItemKind
  plugin: ItemsPlugin | null
}

interface Located extends Registered {
  id: string
}

const FILES = { id: FILES_WINDOW, items: { path: '', kinds: [FILE_KIND] } }

function storedOf({ kind, name, code, detail, icon }: ProjectItem): StoredItem {
  return { kind, name, ...(code ? { code } : {}), ...(detail ? { detail } : {}), ...(icon ? { icon } : {}) }
}

export class ProjectItems {
  readonly #options: ProjectItemsOptions
  readonly #files: FileItems

  constructor(options: ProjectItemsOptions) {
    this.#options = options
    this.#files = options.files ?? new FileItems()
  }

  #locate(source: CitationSource): Located | null {
    if (source.window === FILES_WINDOW) {
      const found = itemKindOf(FILES as Parameters<typeof itemKindOf>[0], source)
      return found ? { window: source.window, plugin: null, ...found } : null
    }
    const plugin = this.#options.plugins
      .plugins()
      .find((candidate) => candidate.manifest.id === windowPlugin(source.window))
    const found = plugin ? itemKindOf(plugin.manifest, source) : null
    return plugin && found ? { window: source.window, plugin, ...found } : null
  }

  locates(source: CitationSource) {
    return this.#locate(source) !== null || this.#options.plugins.places(source)
  }

  #info(projectId: string, { window, kind, plugin }: Registered, item: ProjectItem): ProjectItemInfo {
    const source = itemSource(window, kind, item.id)
    return {
      key: sourceKey(source),
      source,
      kind: itemKindId(window, kind.id),
      kindName: kind.name,
      code: item.code || null,
      name: item.name,
      detail: item.detail || null,
      icon: item.icon ?? kind.icon ?? plugin?.manifest.icon ?? null,
      thumb: plugin && item.thumb ? `${this.#options.plugins.base(plugin, projectId)}${item.thumb}` : null,
    }
  }

  #kindInfo({ window, kind, plugin }: Registered, counted: ItemKindCount): ProjectItemKindInfo {
    return {
      id: itemKindId(window, kind.id),
      window,
      kind: kind.id,
      name: kind.name,
      icon: kind.icon ?? plugin?.manifest.icon ?? null,
      total: counted.total,
      count: counted.count,
      text: counted.text ?? null,
    }
  }

  async find(
    projectId: string,
    request: { query: string; kind: string | null; limit: number; window?: string | null },
  ): Promise<ProjectItemsResponse> {
    const asks = (window: string) => !request.window || request.window === window
    const project = this.#options.projects.resolve(projectId)
    const kinds: ProjectItemKindInfo[] = []
    const lists: { rank: number; item: ProjectItemInfo }[][] = []
    const starting: LocalizedText[] = []
    const failed: LocalizedText[] = []
    const take = (window: string, declared: readonly ProjectItemKind[], plugin: ItemsPlugin | null) => {
      const wanted = declared.find((kind) => itemKindId(window, kind.id) === request.kind)
      return {
        request: {
          query: request.query,
          kind: wanted?.id ?? null,
          limit: request.kind === null || wanted ? request.limit : 0,
        },
        add: (found: { kinds: ItemKindCount[]; items: ProjectItem[] }) => {
          const list: { rank: number; item: ProjectItemInfo }[] = []
          for (const counted of found.kinds) {
            const kind = declared.find((candidate) => candidate.id === counted.id)
            if (kind) kinds.push(this.#kindInfo({ window, kind, plugin }, counted))
          }
          for (const item of found.items) {
            const kind = declared.find((candidate) => candidate.id === item.kind)
            if (kind)
              list.push({
                rank: itemRank(item, request.query),
                item: this.#info(projectId, { window, kind, plugin }, item),
              })
          }
          lists.push(list)
        },
      }
    }
    if (asks(FILES_WINDOW)) {
      const files = take(FILES_WINDOW, [FILE_KIND], null)
      files.add(this.#files.find(projectId, project.dir, files.request))
    }
    const plugins = this.#options.plugins.plugins().filter((plugin) => asks(plugin.manifest.id))
    const asked = await Promise.all(
      plugins.map(async (plugin) => {
        const part = take(plugin.manifest.id, plugin.manifest.items?.kinds ?? [], plugin)
        return {
          plugin,
          part,
          answer: await this.#options.plugins.ask(plugin, { action: 'find', projectId, ...part.request }),
        }
      }),
    )
    for (const { plugin, part, answer } of asked) {
      if (answer.state === 'ok') part.add(answer.value)
      else (answer.state === 'starting' ? starting : failed).push(plugin.manifest.name)
    }
    const items = lists
      .flat()
      .sort((a, b) => a.rank - b.rank)
      .slice(0, request.limit)
      .map((found) => found.item)
    return { kinds, items, starting, failed }
  }

  async #resolve(projectId: string, located: readonly Located[]) {
    const dir = this.#options.projects.resolve(projectId).dir
    const answers = new Map<string, Answer<ProjectItem[]>>()
    const groups = new Map<string, Located[]>()
    for (const entry of located) groups.set(entry.window, [...(groups.get(entry.window) ?? []), entry])
    await Promise.all(
      [...groups].map(async ([window, entries]) => {
        const refs: ItemRef[] = entries.map((entry) => ({ kind: entry.kind.id, id: entry.id }))
        const plugin = entries[0]?.plugin
        if (!plugin) return answers.set(window, { state: 'ok', value: this.#files.resolve(dir, refs) })
        const answer = await this.#options.plugins.ask(plugin, { action: 'resolve', projectId, refs })
        return answers.set(window, answer.state === 'ok' ? { state: 'ok', value: answer.value.items } : answer)
      }),
    )
    return (entry: Located): { state: BookmarkState; item: ProjectItem | null } => {
      const answer = answers.get(entry.window)
      if (answer?.state !== 'ok') return { state: 'unknown', item: null }
      const item = answer.value.find((candidate) => candidate.kind === entry.kind.id && candidate.id === entry.id)
      return item ? { state: 'here', item } : { state: 'missing', item: null }
    }
  }

  async list(projectId: string): Promise<Bookmark[]> {
    const shown = this.#options.bookmarks.list(projectId).flatMap((stored) => {
      const located = this.#locate(stored.source)
      return located ? [{ stored, located }] : []
    })
    const answerOf = await this.#resolve(
      projectId,
      shown.map((entry) => entry.located),
    )
    return shown.map(({ stored, located }) => {
      const { state, item } = answerOf(located)
      const named = item && (item.name || item.code) ? item : null
      if (named) this.#remember(projectId, stored, storedOf(named))
      const name = located.plugin ? stored.item.name : fileName(located.id)
      const current: ProjectItem = named ?? { ...stored.item, name, id: located.id }
      return { ...this.#info(projectId, located, current), state }
    })
  }

  #remember(projectId: string, stored: StoredBookmark, item: StoredItem) {
    if (JSON.stringify(stored.item) !== JSON.stringify(item))
      this.#options.bookmarks.remember(projectId, stored.key, item)
  }

  async set(projectId: string, source: CitationSource, on: boolean): Promise<SetBookmarkResponse> {
    const copy = copyOf(itemsCopy)
    const { bookmarks, publish } = this.#options
    this.#options.projects.resolve(projectId)
    let changed = false
    if (!on) changed = bookmarks.remove(projectId, source)
    else if (!bookmarks.has(projectId, source)) {
      const located = this.#locate(source)
      if (!located) return { ok: false, error: copy.notBookmarkable }
      const { state, item } = (await this.#resolve(projectId, [located]))(located)
      if (!item) {
        const name = localized(located.plugin?.manifest.name ?? FILE_KIND.name)
        return { ok: false, error: state === 'missing' ? copy.gone : copy.notReady(name) }
      }
      this.#options.projects.resolve(projectId)
      try {
        changed = bookmarks.add(projectId, source, storedOf(item))
      } catch (error) {
        if (error instanceof BookmarksFull) return { ok: false, error: copy.full(BOOKMARKS_LIMIT) }
        throw error
      }
    }
    if (changed) publish({ type: 'bookmarks', projectId })
    return { ok: true, bookmarks: await this.list(projectId) }
  }

  async cite(projectId: string, source: CitationSource): Promise<CiteItemResponse> {
    const copy = copyOf(itemsCopy)
    const located = this.#locate(source)
    if (!located?.plugin) return { ok: false, error: copy.notBookmarkable }
    const ref: ItemRef = { kind: located.kind.id, id: located.id }
    const answer = await this.#options.plugins.ask(located.plugin, { action: 'cite', projectId, ref })
    if (answer.state !== 'ok') return { ok: false, error: copy.notReady(localized(located.plugin.manifest.name)) }
    const { card } = answer.value
    return card
      ? { ok: true, title: card.title, text: card.text, handoff: card.handoff ?? null }
      : { ok: false, error: copy.gone }
  }

  itemsChanged(projectId: string | null) {
    this.#options.publish({ type: 'items', projectId })
  }

  filesChanged(projectId: string, moved?: { from: string; to: string }) {
    this.#files.forget(projectId)
    if (moved && this.#options.bookmarks.move(projectId, movedFileSource(moved.from, moved.to)))
      this.#options.publish({ type: 'bookmarks', projectId })
    this.itemsChanged(projectId)
  }

  forgetFiles(projectId: string) {
    this.#files.forget(projectId)
  }

  forget(projectId: string) {
    this.forgetFiles(projectId)
    this.#options.bookmarks.forget(projectId)
  }
}
