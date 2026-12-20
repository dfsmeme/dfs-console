import { rm } from 'node:fs/promises'
import {
  clipProjectDeleteItems,
  clipProjectDeleteText,
  copyOf,
  formatList,
  localized,
  type ProjectDeleteFailure,
  type ProjectDeleteLine,
  type ProjectDeleteReport,
  type ProjectDeleteRequest,
  projectDeleteErrorReason,
} from '@dfs/contracts'
import type { ImportJob } from '../shared/api.ts'
import { formatBytes } from '../shared/bytes.ts'
import { projectText, usingProjectText } from '../shared/project-text.ts'
import { projectDeleteCopy } from './copy/project-delete.ts'
import type { DerivedFiles } from './derive.ts'
import type { AssetRecord, KeptAsset, Library } from './library.ts'
import type { ProjectNames } from './projects.ts'
import { isMovingError, type StorageGate } from './storage.ts'
import type { Uploads } from './uploads.ts'
import type { AssetUses } from './uses.ts'

export interface AssetsDeleteDeps {
  containsSource?: (projectId: string, projectDir?: string) => Promise<boolean>
  library: Pick<Library, 'projectDeletion' | 'removeForProject' | 'forgetProject' | 'hasUnverifiedSource'>
  derived: Pick<DerivedFiles, 'forget'>
  gate: Pick<StorageGate, 'moving' | 'write' | 'path'>
  names: Pick<ProjectNames, 'lookup' | 'known'>
  uploads: Pick<Uploads, 'ofProject' | 'cancel' | 'forgetProject'>
  importing: () => ImportJob | null
  collecting: (projectId: string) => boolean
  uses: Pick<AssetUses, 'find'>
}

export const MOVING_BLOCKED = (): string => copyOf(projectDeleteCopy).movingBlocked
const RUNNING_IMPORT = new Set<ImportJob['state']>(['scanning', 'importing', 'waiting'])

type NameOf = (id: string) => string

function keepReason(kept: KeptAsset, userName: NameOf, broughtName: NameOf) {
  if (kept.usedBy.length) return copyOf(projectDeleteCopy).usedBy(formatList(kept.usedBy.map(userName)))
  return copyOf(projectDeleteCopy).broughtBy(formatList(kept.broughtBy.map(broughtName)))
}

async function withElsewhere(deps: AssetsDeleteDeps, projectId: string) {
  const plan = deps.library.projectDeletion(projectId)
  const found = await deps.uses.find(
    plan.remove.map((record) => record.id),
    projectId,
  )
  const users = new Map<string, Set<string>>()
  for (const use of found.uses) users.set(use.id, (users.get(use.id) ?? new Set()).add(use.projectId))
  const remove: AssetRecord[] = []
  const unsure: AssetRecord[] = []
  const keep = [...plan.keep]
  for (const record of plan.remove) {
    const usedBy = [...(users.get(record.id) ?? [])]
    if (usedBy.length) keep.push({ record, usedBy, broughtBy: [] })
    else if (found.unanswered.length) unsure.push(record)
    else remove.push(record)
  }
  return { remove, keep, unsure, unanswered: found.unanswered }
}

function line(text: string, items: readonly string[]): ProjectDeleteLine {
  return { text: clipProjectDeleteText(text), items: clipProjectDeleteItems(items) }
}

export async function assetsProjectDelete(
  deps: AssetsDeleteDeps,
  request: ProjectDeleteRequest,
): Promise<ProjectDeleteReport> {
  const { projectId } = request
  const sourceProblem = async () => {
    if (!(await deps.containsSource?.(projectId, request.projectDir))) return null
    const copy = copyOf(projectDeleteCopy)
    return deps.library.hasUnverifiedSource(projectId) ? copy.unverifiedSource : copy.linkedSource
  }
  if (request.prepareOnly) return { blocked: await sourceProblem(), deletes: [], keeps: [], failures: [] }
  const plan = await withElsewhere(deps, projectId)
  const labelOf = await deps.names.lookup()
  const broughtName = (id: string) => projectText(labelOf(id)?.name ?? null, deps.names.known)
  const userName = (id: string) => usingProjectText(labelOf(id)?.name ?? null, deps.names.known)
  const pending = await deps.uploads.ofProject(projectId)
  const job = deps.importing()
  const sourceBlocked = deps.gate.moving ? MOVING_BLOCKED() : await sourceProblem()
  const blocked =
    sourceBlocked ??
    (job && job.projectId === projectId && RUNNING_IMPORT.has(job.state)
      ? copyOf(projectDeleteCopy).importing
      : deps.collecting(projectId)
        ? copyOf(projectDeleteCopy).collecting
        : pending.some((upload) => upload.state === 'finishing')
          ? copyOf(projectDeleteCopy).uploadFinishing
          : null)
  const bytes = plan.remove.reduce((sum, record) => sum + record.size, 0)
  const deletes: ProjectDeleteLine[] = plan.remove.length
    ? [
        line(
          copyOf(projectDeleteCopy).removeSummary(plan.remove.length, formatBytes(bytes)),
          plan.remove.map((record) => `${record.name} · ${formatBytes(record.size)}`),
        ),
      ]
    : []
  const shared = plan.keep.filter((kept) => kept.usedBy.length || kept.broughtBy.length)
  const keeps = shared.length
    ? [
        line(
          copyOf(projectDeleteCopy).sharedSummary(shared.length),
          shared.map((kept) => `${kept.record.name} · ${keepReason(kept, userName, broughtName)}`),
        ),
      ]
    : []
  if (plan.unsure.length)
    keeps.push(
      line(
        copyOf(projectDeleteCopy).unsureSummary(
          plan.unsure.length,
          formatList(plan.unanswered.map(({ name }) => localized(name))),
        ),
        plan.unsure.map((record) => `${record.name} · ${formatBytes(record.size)}`),
      ),
    )
  const report: ProjectDeleteReport = { blocked, deletes, keeps, failures: [] }
  if (request.action === 'check' || blocked) return report
  for (const upload of pending) await deps.uploads.cancel(upload.id, upload.batchId)
  const failures: ProjectDeleteFailure[] = []
  const left: string[] = []
  for (const record of plan.remove) {
    const file = deps.gate.path(record.fileKey)
    try {
      await deps.gate.write(async () => {
        await rm(file, { force: true })
        deps.library.removeForProject(record.id, projectId)
      })
    } catch (error) {
      left.push(record.id)
      const reason = isMovingError(error) ? copyOf(projectDeleteCopy).movingStorage : projectDeleteErrorReason(error)
      failures.push({
        text: clipProjectDeleteText(copyOf(projectDeleteCopy).deleteFailed(record.name, reason)),
        path: file,
      })
      continue
    }
    await deps.derived.forget(record).catch(() => {})
  }
  deps.library.forgetProject(projectId, left)
  deps.uploads.forgetProject(projectId)
  return { ...report, failures: failures.slice(0, 50) }
}
