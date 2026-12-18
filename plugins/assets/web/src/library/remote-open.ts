import type { AssetKind, RemoteAssetItem, RemoteMachineAssets, RemotePreviewStatus } from '../../../shared/api'
import { matchesRemoteFilter } from '../../../shared/remote-filter'

export interface RemoteListed {
  machines: RemoteMachineAssets[]
  query: string
  kind: AssetKind | null
}

export function remoteOpenGone(open: RemoteAssetItem, listed: RemoteListed) {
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
