import { lstatSync, realpathSync, unlinkSync } from 'node:fs'
import { dirname } from 'node:path'
import { copyOf } from '@dfs/contracts'
import { offlineCopy } from '../shared/copy/offline.ts'
import type { CacheReport } from '../shared/offline.ts'
import { fileKeyFor, sha256Text } from './hash.ts'
import type { AssetRecord } from './library.ts'
import type { OfflineDeps, Origin } from './offline-index.ts'
import { fingerprint } from './open-file.ts'

export async function offlineCache(deps: OfflineDeps, version?: string): Promise<CacheReport> {
  const { originals, remote, uses } = deps
  const { db, library, gate } = originals
  const rows = db.prepare('SELECT * FROM offline_cache ORDER BY asset_id').all()
  const machines = new Map<string, CacheReport['machines'][number]>()
  const candidates: { record: AssetRecord; stamp: string; origin: Origin; missing: boolean }[] = []
  const safe = db.prepare(`SELECT 1 FROM offline_cache c JOIN assets a ON a.id=c.asset_id WHERE a.id=? AND c.stamp=?
    AND a.project_id IS NULL AND a.preservation='managed' AND a.updated_at=a.uploaded_at
    AND NOT EXISTS (SELECT 1 FROM offline_pins WHERE asset_id=a.id)
    AND NOT EXISTS (SELECT 1 FROM asset_refs WHERE asset_id=a.id)
    AND NOT EXISTS (SELECT 1 FROM asset_projects WHERE asset_id=a.id)
    AND NOT EXISTS (SELECT 1 FROM asset_favorites WHERE asset_id=a.id)
    AND NOT EXISTS (SELECT 1 FROM collection_items WHERE asset_id=a.id)
    AND NOT EXISTS (SELECT 1 FROM asset_renders WHERE asset_id=a.id)
    AND NOT EXISTS (SELECT 1 FROM asset_locations WHERE asset_id=a.id AND (state IS NOT NULL OR source!='device'))`)
  function unchanged(record: AssetRecord, stamp: string, missing: boolean) {
    try {
      if (!safe.get(record.id, stamp) || record.fileKey !== fileKeyFor(record.hash, record.ext)) return false
      const path = gate.path(record.fileKey)
      const info = lstatSync(path, { bigint: true, throwIfNoEntry: false })
      if (missing) return !info && realpathSync(dirname(path)) === dirname(path)
      return !!info && info.isFile() && info.nlink === 1n && fingerprint(info) === stamp && realpathSync(path) === path
    } catch {
      return false
    }
  }
  const references = await uses.find(rows.map((r) => String(r.asset_id)))
  const blocked = new Set(references.uses.map((u) => u.id))
  for (const row of rows) {
    const record = library.get(String(row.asset_id))
    if (!record) continue
    const stamp = String(row.stamp)
    const origin = JSON.parse(String(row.origin)) as Origin
    const machine = machines.get(origin.machine) ?? {
      id: origin.machine,
      name: origin.machineName,
      size: 0,
      freeable: 0,
      missing: 0,
    }
    machines.set(origin.machine, machine)
    const state = await originals.stored(record)
    const missing = state === 'missing'
    if (!missing) machine.size += record.size
    if (
      references.unanswered.length ||
      blocked.has(record.id) ||
      state === 'conflict' ||
      !unchanged(record, stamp, missing) ||
      origin.hash !== record.hash
    )
      continue
    if (!(await remote.original(origin, null).catch(() => null))) continue
    candidates.push({ record, stamp, origin, missing })
    if (missing) machine.missing++
    else machine.freeable += record.size
  }
  const digest = sha256Text(JSON.stringify(candidates.map((c) => [c.record.id, c.stamp, c.origin, c.missing])))
  if (version) {
    if (version !== digest) throw new Error(copyOf(offlineCopy).stale)
    for (const { record, stamp, origin, missing } of candidates) {
      await remote.original(origin, null)
      const latest = await uses.find([record.id])
      if (latest.unanswered.length || latest.uses.length) throw new Error(copyOf(offlineCopy).stale)
      await gate.write(async () => {
        if (!unchanged(record, stamp, missing)) throw new Error(copyOf(offlineCopy).stale)
        library.remove(record.id, missing ? undefined : () => unlinkSync(gate.path(record.fileKey)))
      })
      await deps.forget(record)
    }
  }
  return { machines: [...machines.values()], version: digest }
}
