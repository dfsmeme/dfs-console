import {
  ASSET_PICK_CANCEL,
  ASSET_PICKED,
  type AssetPickerMessage,
  type AssetPickMedia,
  type PickedAsset,
  parseAssetPickSession,
} from '@dfs/contracts'
import type { AssetItem } from '../../../shared/api'

export class PickSessions {
  #session = 1
  #open = true
  readonly #uploads = new Map<string, number>()
  readonly #listeners = new Set<() => void>()

  get open() {
    return this.#open
  }

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  setOpen(open: boolean) {
    if (open === this.#open) return
    if (open) this.#session += 1
    this.#open = open
    for (const listener of this.#listeners) listener()
  }

  track(keys: readonly string[]) {
    for (const key of keys) this.#uploads.set(key, this.#session)
  }

  claims(key: string) {
    const session = this.#uploads.get(key)
    this.#uploads.delete(key)
    return this.#open && session === this.#session
  }
}

export function pickable(asset: Pick<AssetItem, 'media'>, media: readonly AssetPickMedia[]) {
  return media.length === 0 || (media as readonly string[]).includes(asset.media)
}

export function pickedOf(asset: Pick<AssetItem, 'id' | 'name' | 'kind' | 'mimeType'>): PickedAsset {
  return { id: asset.id, name: asset.name, kind: asset.kind, mimeType: asset.mimeType } as PickedAsset
}

const embedded = typeof window !== 'undefined' && window.parent !== window

function tellOpener(message: AssetPickerMessage) {
  if (embedded) window.parent.postMessage(message, window.location.origin)
}

export function sendPicked(asset: PickedAsset) {
  tellOpener({ method: ASSET_PICKED, params: { asset } })
}

export function sendPickCancel() {
  tellOpener({ method: ASSET_PICK_CANCEL, params: {} })
}

export function listenPickSession(sessions: PickSessions) {
  const onMessage = (event: MessageEvent) => {
    if (event.source !== window.parent || event.origin !== window.location.origin) return
    const message = parseAssetPickSession(event.data)
    if (message) sessions.setOpen(message.params.open)
  }
  window.addEventListener('message', onMessage)
  return () => window.removeEventListener('message', onMessage)
}
