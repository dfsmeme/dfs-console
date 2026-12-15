import type { ItemCard, ItemEntry, ItemKindEntries, ItemRef, Shot } from '@dfs/contracts'
import type { ItemsSource } from '@dfs/plugin-server/items'
import { frameThumbWidth } from '../shared/api.ts'
import { shotCard } from '../shared/shot-card.ts'
import type { Service } from './service.ts'

export const SHOT_ITEM = 'shot'
const THUMB_WIDTH = 80

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

export function shotCode(at: number) {
  return `S${String(at + 1).padStart(2, '0')}`
}

type ItemsService = Pick<Service, 'list' | 'board' | 'placement' | 'storyboardView' | 'frameKeyOf'>

export class ShotItems implements ItemsSource {
  readonly #service: ItemsService

  constructor(service: ItemsService) {
    this.#service = service
  }

  #voices() {
    const { shots } = this.#service.placement()
    return (at: number) => oneLine((shots[at]?.fragments ?? []).join(''))
  }

  #entry(shot: Shot, at: number, voice: string, panelName: string): ItemEntry {
    const frame = shot.html ? this.#service.frameKeyOf(shot.id) : null
    const width = frameThumbWidth(THUMB_WIDTH, this.#service.board.width)
    return {
      item: {
        kind: SHOT_ITEM,
        id: shot.id,
        code: shotCode(at),
        name: voice || panelName,
        ...(voice && panelName ? { detail: panelName } : {}),
        ...(frame ? { thumb: `api/frames/${encodeURIComponent(shot.id)}/thumb?k=${frame}&w=${width}` } : {}),
      },
      words: [voice],
    }
  }

  kinds(): ItemKindEntries[] {
    const { shots: placed } = this.#service.placement()
    const voice = this.#voices()
    const panels = new Map(
      (this.#service.storyboardView().brief?.panels ?? []).map((panel) => [panel.id as string, panel.name]),
    )
    return [
      {
        id: SHOT_ITEM,
        entries: this.#service.list.shots.map((shot, at) =>
          this.#entry(shot, at, voice(at), panels.get(placed[at]?.panels[0] ?? '') ?? ''),
        ),
      },
    ]
  }

  card(ref: ItemRef): ItemCard | null {
    const at = this.#service.list.shots.findIndex((shot) => shot.id === ref.id)
    if (at < 0) return null
    const voice = this.#voices()(at)
    const panel = this.#service.placement().shots[at]?.panels[0] ?? ''
    const panelName = (this.#service.storyboardView().brief?.panels ?? []).find((item) => item.id === panel)?.name ?? ''
    return shotCard({ id: ref.id, number: at + 1, voice, name: voice || panelName })
  }
}
