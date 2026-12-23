import {
  ASSET_SIZE_QUERY,
  ASSET_SMALL_SIZE,
  copyOf,
  ITEM_CARD_TITLE_LIMIT,
  type ItemCard,
  type ItemEntry,
  type ItemKindEntries,
  type ItemRef,
  type ProjectItem,
  refHandoffId,
  type StoryboardPanel,
  styleIdsUsed,
} from '@dfs/contracts'
import type { ItemsSource } from '@dfs/plugin-server/items'
import { styleCardAgentText } from '../shared/agent-text/style-card.ts'
import { panelCode, voiceOf } from '../shared/panel-text.ts'
import { refCard } from '../shared/ref-card.ts'
import { itemsCopy } from './copy/items.ts'
import type { Service } from './service.ts'

export const PANEL_ITEM = 'panel'
export const STYLE_ITEM = 'style'
export const STYLES_FRESH_MS = 2000
export const STYLES_WAIT_MS = 3000

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()
const plainLine = (text: string) => oneLine(text.replace(/^\s*(?:#+|[-*])\s+/gm, ''))

type ItemsService = Pick<Service, 'board' | 'style' | 'mediaOf' | 'refreshStyles'>

export class StoryboardItems implements ItemsSource {
  readonly #service: ItemsService
  readonly #now: () => number
  #stylesAt = Number.NEGATIVE_INFINITY

  constructor(service: ItemsService, now: () => number = Date.now) {
    this.#service = service
    this.#now = now
  }

  async #freshStyles() {
    if (this.#now() - this.#stylesAt < STYLES_FRESH_MS) return
    this.#stylesAt = this.#now()
    let timer: NodeJS.Timeout | undefined
    const waited = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, STYLES_WAIT_MS)
    })
    await Promise.race([this.#service.refreshStyles(), waited])
    clearTimeout(timer)
  }

  #thumb(panel: StoryboardPanel) {
    for (const material of panel.materials) {
      const type = this.#service.mediaOf(material)?.mimeType
      if (material.ref?.kind === 'asset' && type && !type.startsWith('audio/'))
        return `api/library/${encodeURIComponent(material.ref.assetId)}/thumbnail?${ASSET_SIZE_QUERY}=${ASSET_SMALL_SIZE}`
    }
    return null
  }

  #panel(panel: StoryboardPanel, at: number): ItemEntry {
    const voice = oneLine(voiceOf(panel))
    const thumb = this.#thumb(panel)
    return {
      item: {
        kind: PANEL_ITEM,
        id: panel.id,
        code: panelCode(at),
        name: panel.name || voice,
        ...(panel.name && voice ? { detail: voice } : {}),
        ...(thumb ? { thumb } : {}),
      },
      words: [voice],
    }
  }

  #style(id: string): ProjectItem {
    const { name, look, shownCover, version } = this.#service.style(id)
    const detail = plainLine(look ?? '')
    return {
      kind: STYLE_ITEM,
      id,
      name: name ?? '',
      ...(detail ? { detail } : {}),
      ...(shownCover ? { thumb: `api/styles/${encodeURIComponent(id)}/cover?v=${version}` } : {}),
    }
  }

  #styleText(ids: readonly string[]) {
    const copy = copyOf(itemsCopy)
    const { main } = this.#service.board.style
    const shown = main ?? (ids.length === 1 ? ids[0] : undefined)
    if (shown) return this.#service.style(shown).name ?? undefined
    return ids.length ? copy.styles(ids.length) : copy.noStyle
  }

  async kinds(): Promise<ItemKindEntries[]> {
    await this.#freshStyles()
    const { board } = this.#service
    const ids = styleIdsUsed(board)
    const text = this.#styleText(ids)
    return [
      {
        id: STYLE_ITEM,
        entries: ids.flatMap((id) => {
          const item = this.#style(id)
          return item.name ? [{ item }] : []
        }),
        ...(text === undefined ? {} : { text }),
      },
      { id: PANEL_ITEM, entries: board.panels.map((panel, at) => this.#panel(panel, at)) },
    ]
  }

  async resolve(refs: readonly ItemRef[]): Promise<ProjectItem[]> {
    if (refs.some((ref) => ref.kind === STYLE_ITEM)) await this.#freshStyles()
    const { board } = this.#service
    const styles = new Set<string>(styleIdsUsed(board))
    const places = new Map(board.panels.map((panel, at) => [panel.id as string, at]))
    return refs.flatMap((ref) => {
      if (ref.kind === STYLE_ITEM) return styles.has(ref.id) ? [this.#style(ref.id)] : []
      const at = places.get(ref.id)
      const panel = at === undefined ? undefined : board.panels[at]
      return panel && at !== undefined ? [this.#panel(panel, at).item] : []
    })
  }

  async card(ref: ItemRef): Promise<ItemCard | null> {
    if (ref.kind === PANEL_ITEM) return refCard(this.#service.board.panels, ref.id)
    const [style] = await this.resolve([ref])
    if (!style) return null
    const say = copyOf(styleCardAgentText)
    const name = style.name || style.id
    return {
      title: copyOf(itemsCopy).styleTitle(name).slice(0, ITEM_CARD_TITLE_LIMIT),
      text: [say.intro(name), say.idLine(style.id), say.toolNote].join('\n'),
      handoff: refHandoffId(STYLE_ITEM, style.id),
    }
  }
}
