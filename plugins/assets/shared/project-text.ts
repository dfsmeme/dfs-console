import { copyOf } from '@dfs/contracts'
import { projectTextCopy } from './copy/project-text.ts'
export const REMOVED_PROJECT = (): string => copyOf(projectTextCopy).removedProject
export const UNKNOWN_PROJECT = (): string => copyOf(projectTextCopy).unknownProject
export const UNKNOWN_PROJECT_HINT = (): string => copyOf(projectTextCopy).unknownHint

export function projectText(name: string | null, namesKnown: boolean) {
  if (name) return name
  return namesKnown ? REMOVED_PROJECT() : UNKNOWN_PROJECT()
}
