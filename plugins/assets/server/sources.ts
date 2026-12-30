import path from 'node:path'
import { copyOf, ProjectId } from '@dfs/contracts'
import { transaction } from '@dfs/plugin-server/database'
import { z } from 'zod'
import type { AssetLocation, LinkedSource, SourceMode, SourcePlan, SourceResponse } from '../shared/api.ts'
import { sourceCopy } from '../shared/copy/sources.ts'
import { planProblem } from '../shared/source-plan.ts'
import { type HistoricalLocation, recoverLocation } from './db.ts'
import { sha256Text } from './hash.ts'
import type { Importer } from './importer.ts'
import { LIST_LIMIT } from './library.ts'
import type { Originals } from './originals.ts'
import { SourceIndex, warningText } from './source-index.ts'
import { freeBytes } from './storage.ts'
import type { AssetUses } from './uses.ts'

const paths = z.array(z.string()).max(LIST_LIMIT)
const id = z.string().min(1)
const command = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('link'),
    projectId: ProjectId.nullable(),
    selections: z
      .array(
        z.object({
          root: id,
          selected: paths.min(1),
          scope: z.object({ trees: paths, files: paths, top: z.boolean() }),
        }),
      )
      .min(1)
      .max(LIST_LIMIT),
  }),
  z.object({
    action: z.literal('scan'),
    id,
    relocate: id.optional(),
    accept: z.object({ path: id, hash: id }).optional(),
  }),
  z.object({
    action: z.enum(['plan', 'confirm']),
    id,
    mode: z.enum(['used', 'all', 'remove']),
    version: id.optional(),
    restore: z.boolean().optional(),
  }),
  z.object({ action: z.literal('detach'), id, projectId: ProjectId, folder: z.string().optional() }),
])
const SETTLE_ATTEMPTS = 3

export class Sources extends SourceIndex {
  readonly #uses?: Pick<AssetUses, 'find'>
  constructor(
    originals: Originals,
    importer: Importer,
    uses?: Pick<AssetUses, 'find'>,
    dirOf?: (id: string) => Promise<string | null>,
  ) {
    super(originals, importer, dirOf)
    this.#uses = uses
  }
  list(): LinkedSource[] {
    const stats = this.db.prepare(
      `SELECT count(*) remaining,coalesce(sum(state IN ('missing','unreadable')),0) missing,coalesce(sum(state='changed'),0) changed FROM asset_locations WHERE source=? AND state NOT IN ('archived','previous')`,
    )
    return this.rows().map((row) => ({
      id: row.id,
      root: row.root,
      offline: !!row.offline,
      warning: warningText(row.warning),
      added: row.added,
      ...(stats.get(row.id) as { remaining: number; missing: number; changed: number }),
      projects: this.db
        .prepare('SELECT folder,project_id AS projectId FROM source_projects WHERE source=?')
        .all(row.id) as { folder: string; projectId: string }[],
    }))
  }
  onlineIds() {
    const rows = this.db
      .prepare(`SELECT DISTINCT l.asset_id FROM asset_locations l
      JOIN linked_sources s ON s.id=l.source WHERE l.state='online' AND s.offline=0`)
      .all()
    return new Set(rows.map((row) => String(row.asset_id)))
  }
  locations(id: string): AssetLocation[] {
    return this.db
      .prepare(
        `SELECT l.source,l.root,l.path,CASE WHEN s.offline=1 AND l.state NOT IN ('previous','archived') THEN 'offline' ELSE l.state END state,l.candidate FROM asset_locations l LEFT JOIN linked_sources s ON l.source=s.id WHERE l.asset_id=? ORDER BY source,path`,
      )
      .all(id) as unknown as AssetLocation[]
  }
  tracking(id: string) {
    return !!this.db
      .prepare("SELECT 1 FROM asset_locations WHERE asset_id=? AND state NOT IN ('previous','archived')")
      .get(id)
  }
  #recovery(id: string) {
    const rows = this.db
      .prepare(
        `SELECT old.source,old.root,old.path,old.asset_id,old.fingerprint,old.root_identity
         FROM asset_locations old JOIN linked_sources current ON old.root=current.root
         WHERE current.id=? AND old.state IN ('archived','previous') AND (
           (old.directories IS NULL AND old.root_identity=current.identity)
           OR (old.root_identity IS NULL AND EXISTS (
             SELECT 1 FROM asset_locations l WHERE l.source=current.id AND l.path=old.path AND l.state='online'
           ))
         ) ORDER BY old.source,old.path,old.asset_id`,
      )
      .all(id) as HistoricalLocation[]
    const pending = rows.filter((row) => !row.root_identity)
    if (!pending.length) return null
    const claimed = new Set(rows.filter((row) => row.root_identity).map((row) => row.source))
    const selected = this.db
      .prepare("SELECT project_id FROM source_projects WHERE source=? AND folder='' ORDER BY project_id")
      .all(id)
      .map((row) => String(row.project_id))
    const owners = new Map<string, Set<string>>()
    for (const row of pending) {
      const projects = owners.get(row.source) ?? new Set<string>()
      owners.set(row.source, projects)
      const origin = this.library.get(row.asset_id)?.projectId
      if (origin) projects.add(origin)
      for (const project of this.library.projectsOf(row.asset_id)) projects.add(project)
      for (const use of this.library.usesOf(row.asset_id)) projects.add(use.projectId)
    }
    const matches = [...owners].filter(([source, projects]) => {
      if (claimed.size && (claimed.size !== 1 || !claimed.has(source))) return false
      if (!selected.length || !projects.size) return owners.size === 1 && projects.size <= 1
      return selected.length === projects.size && selected.every((project) => projects.has(project))
    })
    const source = matches.length === 1 ? matches[0][0] : null
    const projects = source ? [...matches[0][1]].sort() : []
    return { source, projects, selected, rows: pending.filter((row) => row.source === source) }
  }

  async plan(id: string, mode: SourceMode) {
    const entries = this.entries(id)
    const ids = [...new Set(entries.map((e) => e.asset_id))]
    const found = await this.#uses?.find(ids)
    const unknown = !!found?.unanswered.length
    const used = new Set(found?.uses.map((use) => use.id))
    const refs = this.db.prepare(
      'SELECT DISTINCT asset_id FROM asset_refs WHERE asset_id IN (SELECT value FROM json_each(?))',
    )
    for (const row of refs.all(JSON.stringify(ids))) used.add(String(row.asset_id))
    const records = ids.flatMap((key) => {
      const record = this.library.get(key)
      return record && (mode !== 'used' || used.has(key)) ? [record] : []
    })
    let endangered = 0
    let unreadable = 0
    let bytes = 0
    for (const record of records) {
      if (record.preservation === 'external') {
        bytes += record.size
        if (mode !== 'remove') continue
        if (unknown || used.has(record.id)) endangered++
        else if (!this.originals.path(record)) unreadable++
      } else if (!(await this.originals.verified(record, this.originals.gate.readSignal()).catch(() => false))) {
        bytes += record.size
        if (mode === 'remove') unreadable++
      }
    }
    const recovery = mode === 'all' ? this.#recovery(id) : null
    const plan: SourcePlan = {
      canRestore: !!recovery?.source,
      restoreProjects: recovery?.projects,
      count: records.length,
      protected: endangered + unreadable,
      unreadable,
      unknown,
      bytes,
      free: await freeBytes(this.originals.gate.root),
      version: sha256Text(
        JSON.stringify([
          mode,
          entries,
          recovery,
          [...used].sort(),
          unknown,
          bytes,
          endangered,
          unreadable,
          records.map((r) => r.preservation),
        ]),
      ),
    }
    return { records, plan, recovery }
  }
  async #settledPlan(id: string, mode: SourceMode) {
    for (let left = SETTLE_ATTEMPTS; left; left--) {
      await this.importer.whenBackgroundDone()
      if (this.importer.running) return null
      const { revision } = this.library
      const found = await this.plan(id, mode)
      if (revision === this.library.revision && !this.importer.running) return found
    }
    return null
  }
  async execute(input: unknown): Promise<SourceResponse> {
    const bad = (error: string) => ({ ok: false as const, error })
    const copy = copyOf(sourceCopy)
    const parsed = command.safeParse(input)
    if (!parsed.success) return bad(copy.invalid)
    const req = parsed.data
    if (req.action === 'link' || req.action === 'scan') await this.importer.whenBackgroundDone()
    if (req.action === 'link') {
      return this.importer.startWork(req.selections[0].root, req.projectId, 'link', async (job, signal) => {
        for (const selection of req.selections) {
          signal.throwIfAborted()
          await this.create(selection, job, signal)
        }
        job.state = 'done'
      })
    }
    if (req.action === 'detach' && req.folder === undefined) {
      this.library.detach(req.id, req.projectId)
      return { ok: true }
    }
    const source = this.get(req.id)
    if (!source) return bad(copy.stale)
    if (req.action === 'detach') {
      const folder = req.folder ?? ''
      const removed = this.db
        .prepare('DELETE FROM source_projects WHERE source=? AND folder=? AND project_id=?')
        .run(req.id, folder, req.projectId)
      if (removed.changes) {
        const prefix = path.basename(source.root) + (folder ? `/${folder}` : '')
        await this.library.together(async () => {
          const keys = [...this.library.folderPaths(prefix, req.id).keys()]
          this.db
            .prepare(`DELETE FROM asset_projects WHERE project_id=? AND from_source=1 AND asset_id IN (SELECT value FROM json_each(?))
            AND NOT EXISTS (SELECT 1 FROM asset_locations l JOIN source_projects p ON l.source=p.source
            WHERE l.asset_id=asset_projects.asset_id AND p.project_id=asset_projects.project_id AND (p.folder='' OR substr(l.path,instr(l.path,'/')+1,length(p.folder)+1)=p.folder||'/'))`)
            .run(req.projectId, JSON.stringify(keys))
          this.library.sourceChanged()
        })
      }
      return { ok: true }
    }
    if (req.action === 'scan')
      return this.importer.startWork(source.root, null, 'scan', async (job, signal) => {
        await this.scan(source, job, signal, req)
        job.state = 'done'
      })
    if (req.action === 'plan') return { ok: true, plan: (await this.plan(req.id, req.mode)).plan }
    const settled = await this.#settledPlan(req.id, req.mode)
    if (this.importer.busy) return bad(this.importer.busy)
    if (!settled || req.version !== settled.plan.version || !this.get(req.id)) return bad(copy.stale)
    const { records, plan, recovery } = settled
    const problem = planProblem(req.mode, plan, copy)
    if (problem) return bad(problem)
    if (req.mode === 'remove') {
      this.unwatch(req.id)
      await this.library.together(async () =>
        transaction(this.db, () => {
          this.db.prepare('DELETE FROM linked_sources WHERE id=?').run(req.id)
          this.db
            .prepare("DELETE FROM asset_locations WHERE source=? AND state NOT IN ('previous','archived')")
            .run(req.id)
          const refresh =
            this.db.prepare(`UPDATE assets SET folder_path=(SELECT min(path) FROM asset_locations WHERE asset_id=? AND instr(path,'/')>0)
            WHERE id=? AND NOT EXISTS (SELECT 1 FROM asset_locations WHERE asset_id=? AND path=assets.folder_path)`)
          for (const record of records) {
            refresh.run(record.id, record.id, record.id)
            if (record.preservation === 'external' && !this.library.locations(record.id).length)
              this.db.prepare('DELETE FROM assets WHERE id=?').run(record.id)
            if (record.preservation === 'protected' && !this.tracking(record.id))
              this.library.preserve(record.id, 'archived')
          }
          this.library.sourceChanged()
        }),
      )
      return { ok: true }
    }
    return this.importer.startWork(source.root, null, 'archive', async (job, signal) => {
      job.archive = { source: source.id, saved: 0, matched: [] }
      const paths = new Map<string, ReturnType<typeof this.entries>>()
      for (const entry of this.entries(source.id)) {
        const list = paths.get(entry.asset_id) ?? []
        list.push(entry)
        paths.set(entry.asset_id, list)
      }
      const archive = this.db.prepare(
        "UPDATE asset_locations SET state='archived' WHERE source=? AND asset_id=? AND path=? AND state=? AND fingerprint=? AND candidate IS NULL",
      )
      const restored = new Set<string>()
      job.found = records.length
      job.bytesTotal = plan.bytes
      job.state = 'importing'
      for (const record of records) {
        signal.throwIfAborted()
        const locations = paths.get(record.id) ?? []
        job.current = locations[0]?.path ?? record.name
        try {
          await this.originals.preserve(
            record,
            signal,
            (n) => {
              job.bytesDone += n
              this.importer.progress()
            },
            'archive',
          )
          job.archive.saved++
          let completed = false
          for (const entry of locations) {
            signal.throwIfAborted()
            job.current = entry.path
            const unchanged = await this.confirmLocation(source, entry)
            signal.throwIfAborted()
            if (unchanged && archive.run(source.id, record.id, entry.path, entry.state, entry.fingerprint).changes) {
              if (recovery?.source && req.restore) restored.add(entry.path)
              job.archive.matched.push(entry.path)
              completed = true
            } else {
              if (entry.state !== 'changed') this.queue(source.id, entry.path.slice(entry.path.indexOf('/') + 1))
              job.skipped.push({
                path: entry.path,
                kind: 'review',
                reason: entry.state === 'changed' ? copy.reviewChanged : copy.review,
              })
            }
          }
          if (!this.tracking(record.id)) this.library.preserve(record.id, 'archived')
          if (completed) job.imported.push({ id: record.id, name: record.name })
        } catch (e) {
          signal.throwIfAborted()
          job.skipped.push({ path: job.current, kind: 'problem', reason: (e as Error).message })
        }
        job.processed++
        this.importer.progress()
      }
      if (recovery?.source && restored.size) {
        const recover = recoverLocation(this.db)
        transaction(this.db, () => {
          for (const row of recovery.rows) {
            if (restored.has(row.path)) recover(row, source.identity)
          }
        })
      }
      if (!this.entries(source.id).length) {
        this.unwatch(source.id)
        this.db.prepare('DELETE FROM linked_sources WHERE id=?').run(source.id)
      }
      this.library.sourceChanged()
      job.state = 'done'
    })
  }
}
