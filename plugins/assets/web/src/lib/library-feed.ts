import type { AssetList, AssetProbe, DerivedStatus, LibraryVersion, ServerEvent } from '../../../shared/api'
import { asksUnused, type ViewState } from './view-state'

export type LibraryEvent = Extract<ServerEvent, { type: 'library' }>

export class LibraryFeed {
  #run: string | undefined
  #revision = 0
  #derivedFrom = 0
  #derivedSeen = 0
  #attempted = false
  #resumed = false
  readonly #derived = new Map<string, { seq: number; status: DerivedStatus }>()

  receive(event: ServerEvent) {
    if (event.type === 'derived' && event.seq !== undefined) {
      this.#derived.set(event.id, { seq: event.seq, status: event.derived })
      this.#derivedSeen = event.seq
    }
    if (event.type !== 'library') return
    if (event.run !== this.#run) {
      this.#derived.clear()
      this.#derivedSeen = 0
      this.#derivedFrom = 0
    }
    this.#run = event.run
    this.#revision = event.revision
    if (event.derived === undefined) return
    this.#resumed = this.#attempted
    this.#attempted = true
    if (event.derived === this.#derivedSeen) return
    this.#derivedFrom = event.derived
    this.#derivedSeen = event.derived
  }

  lost() {
    this.#attempted = true
  }

  resumes(event: LibraryEvent) {
    return event.run === undefined || (event.derived !== undefined && this.#resumed)
  }

  covers(version: LibraryVersion | undefined) {
    return this.#reaches(version) && version.revision >= this.#revision
  }

  follows(version: LibraryVersion | undefined, event: LibraryEvent) {
    return this.#reaches(version) && version.revision === event.revision - 1
  }

  derivedAfter(version: LibraryVersion | undefined): ReadonlyMap<string, DerivedStatus> {
    const later = new Map<string, DerivedStatus>()
    if (!this.#reaches(version)) return later
    for (const [id, { seq, status }] of this.#derived) if (seq > version.derived) later.set(id, status)
    return later
  }

  #reaches(version: LibraryVersion | undefined): version is LibraryVersion {
    return this.#run !== undefined && version?.run === this.#run && version.derived >= this.#derivedFrom
  }
}

export class LibraryFollower {
  readonly #feed: LibraryFeed
  readonly #reload: (failures?: number) => void
  readonly #cancelReload: () => void
  #version: LibraryVersion | undefined
  #loading: object | null = null
  #heard = 0
  #failures = 0

  constructor(feed: LibraryFeed, reload: (failures?: number) => void, cancelReload: () => void) {
    this.#feed = feed
    this.#reload = reload
    this.#cancelReload = cancelReload
  }

  begin() {
    const request = {}
    const heard = this.#heard
    this.#loading = request
    this.#cancelReload()
    const finish = (covered: boolean) => {
      this.#loading = null
      if (covered) this.#cancelReload()
      else if (this.#heard !== heard) this.#reload()
      else if (this.#failures) this.#reload(this.#failures)
    }
    return {
      loaded: (version: LibraryVersion | undefined) => {
        if (this.#loading !== request) return
        this.#version = version
        this.#failures = 0
        finish(this.#feed.covers(version))
      },
      failed: () => {
        if (this.#loading !== request) return
        this.#version = undefined
        this.#failures += 1
        finish(false)
      },
      cancel: () => {
        if (this.#loading === request) this.#loading = null
      },
    }
  }

  receive(event: LibraryEvent): AssetProbe | null {
    if (this.#loading) {
      if (this.#feed.resumes(event)) this.#reload()
      else this.#heard += 1
      return null
    }
    if (this.#feed.covers(this.#version)) return null
    if (event.probe && this.#version && this.#feed.follows(this.#version, event)) {
      this.#version = { ...this.#version, revision: event.revision }
      return event.probe
    }
    this.#reload()
    return null
  }
}

export function withDerived(list: AssetList, later: ReadonlyMap<string, DerivedStatus>): AssetList {
  if (!later.size) return list
  return {
    ...list,
    assets: list.assets.map((asset) => {
      const derived = later.get(asset.id)
      return derived ? { ...asset, derived } : asset
    }),
  }
}

export function withProbe(
  list: AssetList,
  { previousKind, ...probed }: AssetProbe,
  view: Pick<ViewState, 'kind' | 'show' | 'collection'>,
): AssetList | null {
  const moved = probed.kind !== previousKind
  if (moved && (view.kind || asksUnused(view) || !list.assets.some((asset) => asset.id === probed.id))) return null
  const assets = list.assets.map((asset) => (asset.id === probed.id ? { ...asset, ...probed } : asset))
  if (!moved) return { ...list, assets }
  const { [previousKind]: before = 0, [probed.kind]: after = 0, ...rest } = list.facets.kinds
  const kinds = { ...rest, ...(before > 1 ? { [previousKind]: before - 1 } : {}), [probed.kind]: after + 1 }
  return { ...list, assets, facets: { ...list.facets, kinds } }
}
