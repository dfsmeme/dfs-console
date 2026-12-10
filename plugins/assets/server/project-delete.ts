import { rm } from 'node:fs/promises'
import {
  clipProjectDeleteItems,
  clipProjectDeleteText,
  copyOf,
  formatList,
  type ProjectDeleteFailure,
  type ProjectDeleteLine,
  type ProjectDeleteReport,
  type ProjectDeleteRequest,
  projectDeleteErrorReason,
} from '@dfs/contracts'
import type { ImportJob } from '../shared/api.ts'
import { formatBytes } from '../shared/bytes.ts'
import { projectText } from '../shared/project-text.ts'
import { projectDeleteCopy } from './copy/project-delete.ts'
import type { DerivedFiles } from './derive.ts'
import type { KeptAsset, Library } from './library.ts'
import type { ProjectNames } from './projects.ts'
import { isMovingError, type StorageGate } from './storage.ts'
import type { Uploads } from './uploads.ts'

export interface AssetsDeleteDeps {
  library: Pick<Library, 'projectDeletion' | 'removeForProject' | 'forgetProject'>
  derived: Pick<DerivedFiles, 'forget'>
  gate: Pick<StorageGate, 'moving' | 'write' | 'path'>
  names: Pick<ProjectNames, 'lookup' | 'known'>
  uploads: Pick<Uploads, 'ofProject' | 'cancel' | 'forgetProject'>
  importing: () => ImportJob | null
}

export const MOVING_BLOCKED = (): string => copyOf(projectDeleteCopy).movingBlocked
const RUNNING_IMPORT = new Set<ImportJob['state']>(['scanning', 'importing', 'waiting'])

function keepReason(kept: KeptAsset, nameOf: (id: string) => string) {
  if (kept.usedBy.length) return copyOf(projectDeleteCopy).usedBy(formatList(kept.usedBy.map(nameOf)))
  return copyOf(projectDeleteCopy).broughtBy(formatList(kept.broughtBy.map(nameOf)))
}

function line(text: string, items: readonly string[]): ProjectDeleteLine {
  return { text: clipProjectDeleteText(text), items: clipProjectDeleteItems(items) }
}

export async function assetsProjectDelete(
  deps: AssetsDeleteDeps,
  request: ProjectDeleteRequest,
): Promise<ProjectDeleteReport> {
  const { projectId } = request
  const plan = deps.library.projectDeletion(projectId)
  const labelOf = await deps.names.lookup()
  const nameOf = (id: string) => projectText(labelOf(id)?.name ?? null, deps.names.known)
  const pending = await deps.uploads.ofProject(projectId)
  const job = deps.importing()
  const blocked = deps.gate.moving
    ? MOVING_BLOCKED()
    : job && job.projectId === projectId && RUNNING_IMPORT.has(job.state)
      ? copyOf(projectDeleteCopy).importing
      : pending.some((upload) => upload.state === 'finishing')
        ? copyOf(projectDeleteCopy).uploadFinishing
        : null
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
          shared.map((kept) => `${kept.record.name} · ${keepReason(kept, nameOf)}`),
        ),
      ]
    : []
  const report: ProjectDeleteReport = { blocked, deletes, keeps, failures: [] }
  if (request.action === 'check' || blocked) return report
  for (const upload of pending) await deps.uploads.cancel(upload.id)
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
