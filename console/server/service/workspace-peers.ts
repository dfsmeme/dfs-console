import { fingerprintOf } from '../remote/identity.ts'
import type { RemoteStore } from '../remote/store.ts'

export function workspacePeers(store: RemoteStore) {
  const computers = new Map<string, string>()
  const counts = new Map<string, number>()
  for (const role of ['grantee', 'grantor'] as const) {
    for (const { publicKey, name } of store.peers(role)) {
      if (computers.has(publicKey)) continue
      computers.set(publicKey, name)
      counts.set(name, (counts.get(name) ?? 0) + 1)
    }
  }
  return Array.from(computers, ([key, name]) => (counts.get(name) === 1 ? name : `${name} (${fingerprintOf(key)})`))
}
