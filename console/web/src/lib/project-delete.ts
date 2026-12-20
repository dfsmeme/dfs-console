import { copyOf } from '@dfs/contracts'
import { useSyncExternalStore } from 'react'
import type { ProjectDeletePreview } from '../../../shared/api'
import { projectLabel } from '../../../shared/project-title'
import { projectDeleteCopy } from '../copy/lib/project-delete'

let target: string | null = null
const listeners = new Set<() => void>()
const deletedHere = new Set<string>()

function notify() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function openDeleteProject(projectId: string) {
  target = projectId
  notify()
}

export function closeDeleteProject() {
  target = null
  notify()
}

export function useDeleteProjectTarget() {
  return useSyncExternalStore(subscribe, () => target)
}

export function markDeletedHere(projectId: string) {
  deletedHere.add(projectId)
  return () => deletedHere.delete(projectId)
}

export function wasDeletedHere(projectId: string) {
  return deletedHere.has(projectId)
}

export function confirmMatches(input: string, preview: Pick<ProjectDeletePreview, 'project'>) {
  return input.trim() === projectLabel(preview.project)
}

export function deleteBlocker(preview: ProjectDeletePreview, input: string): string | null {
  if (preview.busy.length) return copyOf(projectDeleteCopy).stopFirst
  if (preview.blocked) return preview.blocked
  if (!confirmMatches(input, preview)) return copyOf(projectDeleteCopy).typeName
  return null
}

export interface DeleteRow {
  key: string
  text: string
  items: string[]
}

function pluginRows(preview: ProjectDeletePreview, pick: 'deletes' | 'keeps', global: boolean): DeleteRow[] {
  return preview.plugins
    .filter((part) => part.global === global)
    .flatMap((part) => part[pick].map((line, index) => ({ key: `${part.plugin}-${pick}-${index}`, ...line })))
}

export function deleteRows(preview: ProjectDeletePreview, formatBytes: (bytes: number) => string) {
  const { dir } = preview
  const threads: DeleteRow[] = preview.threads
    ? [{ key: 'threads', text: copyOf(projectDeleteCopy).threads(preview.threads), items: [] }]
    : []
  const worktrees: DeleteRow[] = preview.worktrees.length
    ? [
        {
          key: 'worktrees',
          text: copyOf(projectDeleteCopy).worktrees(preview.worktrees.length),
          items: preview.worktrees,
        },
      ]
    : []
  const dirRow: DeleteRow[] =
    dir.state === 'delete'
      ? [
          {
            key: 'dir',
            text:
              dir.size === null
                ? copyOf(projectDeleteCopy).projectDir
                : copyOf(projectDeleteCopy).projectDirSize(formatBytes(dir.size)),
            items: [],
          },
        ]
      : []
  const dirKept: DeleteRow[] =
    dir.state === 'keep'
      ? [{ key: 'dir', text: copyOf(projectDeleteCopy).projectDirReason(dir.reason), items: [] }]
      : []
  return {
    deletes: [
      ...threads,
      ...worktrees,
      ...pluginRows(preview, 'deletes', false),
      ...dirRow,
      ...pluginRows(preview, 'deletes', true),
    ],
    keeps: [...pluginRows(preview, 'keeps', false), ...pluginRows(preview, 'keeps', true), ...dirKept],
  }
}
