import { copyOf } from '@dfs/contracts'
import { projectTextCopy } from './copy/project-text.ts'
export const REMOVED_PROJECT = (): string => copyOf(projectTextCopy).removedProject
export const UNKNOWN_PROJECT = (): string => copyOf(projectTextCopy).unknownProject
export const UNKNOWN_PROJECT_HINT = (): string => copyOf(projectTextCopy).unknownHint

export function projectText(name: string | null, namesKnown: boolean) {
  if (name) return name
  return namesKnown ? REMOVED_PROJECT() : UNKNOWN_PROJECT()
}

export const IMPORTED_ORIGIN = (): string => copyOf(projectTextCopy).fromFolder
export const DIRECT_ORIGIN = (): string => copyOf(projectTextCopy).directUpload

export function originText(
  asset: { projectId: string | null; projectName: string | null; imported: boolean },
  namesKnown: boolean,
) {
  if (asset.projectId) return projectText(asset.projectName, namesKnown)
  return asset.imported ? IMPORTED_ORIGIN() : DIRECT_ORIGIN()
}

export function usingProjectText(name: string | null, namesKnown: boolean) {
  return name ?? (namesKnown ? copyOf(projectTextCopy).unlistedProject : UNKNOWN_PROJECT())
}
