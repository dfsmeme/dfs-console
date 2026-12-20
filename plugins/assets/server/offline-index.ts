import { copyOf, ProjectId, parseRemoteRef, remoteMachineLabel, remoteRef } from '@dfs/contracts'
import type { RemoteAssetsResponse } from '../shared/api.ts'
import { offlineCopy } from '../shared/copy/offline.ts'
import type { OfflineFile, OfflineView } from '../shared/offline.ts'
import type { Catalog } from './catalog.ts'
import { sha256Text } from './hash.ts'
import type { AssetRecord } from './library.ts'
import type { Originals } from './originals.ts'
import type { RemoteAssets } from './remote-assets.ts'
import { freeBytes } from './storage.ts'
import type { Uploads } from './uploads.ts'
import type { AssetUses } from './uses.ts'

export interface Origin {
  machine: string
  machineName: string
  ext: string
  id: string
  project: string
  key: string
  hash: string
}

export interface Entry extends OfflineFile {
  origin?: Origin
  disconnected?: boolean
  transferKey?: string
}

export interface OfflineDeps {
  originals: Originals
  remote: RemoteAssets
  uploads: Uploads
  projects: Pick<Catalog, 'destinations'>
  uses: Pick<AssetUses, 'find' | 'inProject'>
  free?: typeof freeBytes
  add: (project: string, id: string) => Promise<void>
  forget: (record: AssetRecord) => Promise<void>
}

export function partKey(project: string, file: Entry) {
  return sha256Text(JSON.stringify([project, file.transferKey ?? file.key]))
}

function projectLinks(originals: Originals, project: string) {
  const links = new Map<string, string>()
  for (const row of originals.db
    .prepare('SELECT ref,hash,grant_key FROM offline_links WHERE project_id=?')
    .all(project))
    links.set(String(row.ref), JSON.stringify([row.hash, row.grant_key]))
  return links
}

export async function projectCatalog(originals: Originals, result: RemoteAssetsResponse, project: string | null) {
  const peer = project && parseRemoteRef(project)
  const links = project && !peer ? projectLinks(originals, project) : null
  for (const machine of result.machines) {
    machine.assets = machine.assets.filter((item) => {
      if (!project) return true
      if (peer) return peer.machine === machine.machine && item.membership?.some((g) => g.id === peer.id)
      return item.membership?.some((g) => g.key && links?.get(item.ref) === JSON.stringify([item.hash, g.key]))
    })
    for (const item of machine.assets) {
      delete item.localId
      if (machine.online && !item.missing) continue
      const local = originals.library.byHash(item.hash)
      if (local && local.size === item.size && (await originals.available(local))) item.localId = local.id
    }
    if (project) machine.total = machine.assets.length
  }
  return result
}

export async function offlineIndex(deps: OfflineDeps, requested: string) {
  const { originals, uploads } = deps
  const { library, db, gate } = originals
  const [local, remote, free] = await Promise.all([
    deps.projects.destinations(),
    deps.remote.list({ machine: null, kind: null, query: null, catalog: true }),
    (deps.free ?? freeBytes)(gate.root),
  ])
  const projects = local.map((p) => ({ id: p.id, name: p.name ?? p.id, remote: false }))
  const known = new Set(projects.map((p) => p.id))
  const unsupported = remote.machines.filter((m) => !m.offlineSupported).map((m) => remoteMachineLabel(m))
  const supported = remote.machines.filter((m) => m.offlineSupported)
  for (const machine of supported)
    for (const file of machine.assets)
      for (const group of file.membership ?? []) {
        const id = remoteRef(machine.machine, group.id)
        if (!group.key || known.has(id) || !ProjectId.safeParse(group.id).success) continue
        known.add(id)
        projects.push({ id, name: `${remoteMachineLabel(machine)} / ${group.name}`, remote: true })
      }
  const project = requested || projects[0]?.id || null
  if (project && !known.has(project)) throw new Error(copyOf(offlineCopy).stale)
  const entries = new Map<string, Entry>()
  let incomplete = false
  const links = project ? projectLinks(originals, project) : new Map<string, string>()
  const peer = project && parseRemoteRef(project)
  if (project && !peer) {
    const listed = library.list({ project })
    const used = new Set(library.refsOfProject(project).map((r) => r.assetId))
    const candidates = listed.records.map((r) => r.id).filter((id) => !used.has(id))
    const extra = await deps.uses.inProject(project, candidates)
    for (const id of extra.ids) used.add(id)
    incomplete = listed.records.length < listed.total || extra.unanswered.length > 0
    for (const record of listed.records) {
      const { name, hash, size, id } = record
      const folders = library
        .locations(id)
        .flatMap((l) =>
          l.path.includes('/') ? [{ source: l.source, path: l.path.slice(0, l.path.lastIndexOf('/')) }] : [],
        )
      const ready = await originals.available(record)
      const key = sha256Text(JSON.stringify([project, id, hash]))
      entries.set(key, {
        key,
        name,
        hash,
        size,
        used: used.has(id),
        machine: null,
        folders,
        state: ready ? 'ready' : 'missing',
        available: true,
        linked: false,
        offset: 0,
        copy: ready && record.preservation === 'external',
        unavailable: !ready,
        localId: id,
      })
    }
  }
  const missingLocal = new Map([...entries.values()].filter((f) => f.unavailable).map((f) => [f.hash, f]))
  const usedIncomplete = incomplete
  if (project)
    for (const machine of supported) {
      if (peer && peer.machine !== machine.machine) continue
      if (machine.incomplete || machine.total > machine.assets.length) incomplete = true
      for (const file of machine.assets) {
        const { id, hash, name, size, ref } = file
        const groups = file.membership ?? []
        const linked = links.get(ref)
        const matches = groups.filter((g) => g.key && (!peer || g.id === peer.id))
        const link = matches.find((g) => linked === JSON.stringify([hash, g.key]))
        const group = link ?? matches[0]
        if (!group?.key) continue
        if (link) links.delete(ref)
        const origin = {
          machine: machine.machine,
          machineName: remoteMachineLabel(machine),
          ext: file.ext,
          id,
          hash,
          project: group.id,
          key: group.key,
        }
        const key = sha256Text(JSON.stringify([project, ref, hash, group.key]))
        const local = library.byHash(hash)
        const stored = local ? await originals.stored(local) : 'missing'
        const external = local?.preservation === 'external' && (await originals.available(local))
        const ready =
          local && local.size === size && (local.preservation === 'external' ? external : stored === 'ready')
        const conflict = stored === 'conflict' || (!!local && local.size !== size)
        const state = ready
          ? 'ready'
          : conflict || file.missing || (local && !machine.online)
            ? 'missing'
            : file.previewCached
              ? 'preview'
              : file.thumbCached
                ? 'thumbnail'
                : 'info'
        const entry: Entry = {
          key,
          origin,
          disconnected: !machine.online,
          hash,
          name,
          size,
          state,
          used: !!peer && group.used,
          linked: !!link,
          available: !!peer || !!link,
          folders: matches.flatMap((g) =>
            g.folder ? [{ source: remoteRef(machine.machine, g.id), path: g.folder }] : [],
          ),
          machine: origin.machineName,
          localId: ready ? local.id : undefined,
          copy: !!ready && local.preservation === 'external',
          unavailable: !ready && (conflict || !!file.missing || !machine.online),
          offset: 0,
        }
        if (!ready) {
          const part = await uploads.offlinePart(partKey(project, entry), origin, size).catch(() => null)
          if (part) entry.offset = part.offset
        }
        const missing = missingLocal.get(hash)
        if (missing && !entry.unavailable && missing.size === size) {
          missing.origin = origin
          missing.transferKey = key
          missing.localId = undefined
          missing.offset = entry.offset
          missing.unavailable = false
          missing.state = entry.state
          missingLocal.delete(hash)
        }
        entries.set(key, entry)
      }
    }
  if (links.size) incomplete = true
  const pins = Number(db.prepare('SELECT count(*) AS n FROM offline_pins WHERE project_id=?').get(project)?.n)
  const view: OfflineView = {
    projects,
    project,
    incomplete,
    usedIncomplete: peer ? incomplete : usedIncomplete,
    unsupported,
    free,
    pins,
    files: [...entries.values()].map(
      ({ origin: _origin, disconnected: _disconnected, transferKey: _transferKey, ...file }) => file,
    ),
    job: null,
  }
  return { view, entries }
}
