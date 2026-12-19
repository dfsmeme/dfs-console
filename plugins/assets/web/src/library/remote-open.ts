import type { AssetKind, RemoteAssetItem, RemoteMachineAssets, RemotePreviewStatus } from '../../../shared/api'
import { matchesRemoteFilter } from '../../../shared/remote-filter'

export interface RemoteListed {
  machines: RemoteMachineAssets[]
  query: string
  kind: AssetKind | null
  confirmed: boolean
}

export const NO_REMOTE: RemoteListed = { machines: [], query: '', kind: null, confirmed: false }

export function shownMachines(listed: RemoteListed) {
  return listed.confirmed ? listed.machines : NO_REMOTE.machines
}

export function shownRemote(picked: RemoteAssetItem | null, listed: RemoteListed) {
  if (!picked || !listed.confirmed || remoteOpenGone(picked, listed)) return null
  return listed.machines.flatMap((entry) => entry.assets).find((asset) => asset.ref === picked.ref) ?? picked
}

export function remoteOpenGone(open: RemoteAssetItem, listed: RemoteListed) {
  if (!listed.confirmed) return false
  const entry = listed.machines.find((machine) => machine.machine === open.machine)
  if (!entry) return true
  if (!entry.stale || entry.assets.some((asset) => asset.ref === open.ref)) return false
  return matchesRemoteFilter(open, listed.query, listed.kind)
}

const refused = new Map<string, RemotePreviewStatus>()

export function refusedPreview(ref: string) {
  return refused.get(ref) ?? null
}

export function notePreview(ref: string, status: RemotePreviewStatus) {
  if (status.state === 'failed' && status.code === 'not-shared') refused.set(ref, status)
}

export function reopenRemote(ref: string) {
  refused.delete(ref)
}
