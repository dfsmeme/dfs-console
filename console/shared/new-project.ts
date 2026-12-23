import { copyOf } from '@dfs/contracts'
import type { CreationStep } from './api.ts'
import { newProjectCopy } from './copy/new-project.ts'

export const SLUG_PATTERN = /^[a-z0-9_]+$/
export const TITLE_LIMIT = 100

export const SLUG_RULE = (): string => copyOf(newProjectCopy).badSlug

export function slugProblem(slug: string) {
  const trimmed = slug.trim()
  if (!trimmed) return null
  return SLUG_PATTERN.test(trimmed) ? null : SLUG_RULE()
}

export function suggestSlug(slug: string) {
  const suggestion = slug
    .trim()
    .toLowerCase()
    .replace(/[\s\-.]+/g, '_')
    .replace(/[^a-z0-9_]/g, '')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
  return suggestion && suggestion !== slug.trim() ? suggestion : null
}

export const CREATION_STEPS: readonly CreationStep[] = ['files', 'git', 'commit']

export function creationStepLabel(step: CreationStep) {
  switch (step) {
    case 'files':
      return copyOf(newProjectCopy).stepFiles
    case 'git':
      return copyOf(newProjectCopy).stepGit
    case 'commit':
      return copyOf(newProjectCopy).stepCommit
  }
}
