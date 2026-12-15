import {
  ASSET_API,
  ASSET_KIND_LABELS,
  copyOf,
  type ItemCard,
  type ItemKindEntries,
  type ItemRef,
  type ProjectItem,
} from '@dfs/contracts'
import type { ItemsSource } from '@dfs/plugin-server/items'
import { assetCard, assetIcon } from '../shared/hand-off.ts'
import { formatDuration, formatResolution } from '../shared/media-format.ts'
import type { Catalog } from './catalog.ts'
import type { AssetRecord, Library } from './library.ts'

export const ASSET_ITEM = 'asset'

export function assetItem(record: AssetRecord): ProjectItem {
  const { media } = record
  const visual = media === 'video' || media === 'image'
  const facts = [
    copyOf(ASSET_KIND_LABELS)[record.kind],
    media === 'video' || media === 'audio' ? formatDuration(record.duration) : null,
    visual ? formatResolution(record.width, record.height) : null,
  ]
  return {
    kind: ASSET_ITEM,
    id: record.id,
    name: record.name,
    detail: facts.filter(Boolean).join(' · '),
    icon: assetIcon(media),
    ...(visual ? { thumb: ASSET_API.thumbnail(record.id, true) } : {}),
  }
}

export class AssetItems implements ItemsSource {
  readonly #library: Pick<Library, 'list' | 'get'>
  readonly #catalog: Pick<Catalog, 'detail'>

  constructor(library: Pick<Library, 'list' | 'get'>, catalog: Pick<Catalog, 'detail'>) {
    this.#library = library
    this.#catalog = catalog
  }

  kinds(projectId: string): ItemKindEntries[] {
    const { records, total } = this.#library.list({ project: projectId })
    return [
      {
        id: ASSET_ITEM,
        entries: records.map((record) => ({ item: assetItem(record) })),
        ...(total > records.length ? { text: String(total) } : {}),
      },
    ]
  }

  resolve(refs: readonly ItemRef[]): ProjectItem[] {
    return refs.flatMap((ref) => {
      const record = this.#library.get(ref.id)
      return record ? [assetItem(record)] : []
    })
  }

  async card(ref: ItemRef, projectId: string): Promise<ItemCard | null> {
    const detail = await this.#catalog.detail(ref.id)
    return detail ? assetCard(detail, projectId) : null
  }
}
