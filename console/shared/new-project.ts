import { copyOf, ENGINE_NAMES, ENGINES, type Engine } from '@dfs/contracts'
import type { CreationStep } from './api.ts'
import { newProjectCopy } from './copy/new-project.ts'
import { personalCopy } from './copy/personal.ts'
import { REMOTION_ENGINE } from './edition.ts'

export const NUMBER_PATTERN = /^\d{3}$/
export const SLUG_PATTERN = /^[a-z0-9_]+$/
export const TITLE_LIMIT = 100

export const NUMBER_RULE = (): string => copyOf(newProjectCopy).badNumber
export const SLUG_RULE = (): string => copyOf(newProjectCopy).badSlug

export function slugProblem(slug: string) {
  const trimmed = slug.trim()
  if (!trimmed) return null
  return SLUG_PATTERN.test(trimmed) ? null : SLUG_RULE()
}

export function numberProblem(number: string) {
  const trimmed = number.trim()
  if (!trimmed) return null
  return NUMBER_PATTERN.test(trimmed) ? null : NUMBER_RULE()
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

export const NEW_PROJECT_ENGINES: readonly Engine[] = REMOTION_ENGINE ? ENGINES : ['hyperframes']

export const ENGINE_RULE = REMOTION_ENGINE
  ? (): string => copyOf(newProjectCopy).chooseEngine
  : (): string => copyOf(newProjectCopy).chooseHyperFrames

export const NO_REMOTION = (): string => copyOf(newProjectCopy).noRemotion

export function newProjectEngine(engine: Engine | null | undefined) {
  return NEW_PROJECT_ENGINES.find((choice) => choice === engine) ?? null
}

export function creationSteps(engine: Engine): CreationStep[] {
  return engine === 'hyperframes' ? ['files', 'git', 'engine', 'gsap', 'commit'] : ['files', 'git', 'engine', 'commit']
}

export function creationStepLabel(step: CreationStep, engine: Engine) {
  switch (step) {
    case 'files':
      return copyOf(newProjectCopy).stepFiles
    case 'git':
      return copyOf(newProjectCopy).stepGit
    case 'engine':
      return REMOTION_ENGINE && engine === 'remotion'
        ? copyOf(personalCopy).stepRemotion(ENGINE_NAMES.remotion)
        : copyOf(newProjectCopy).stepHyperFrames(ENGINE_NAMES.hyperframes)
    case 'gsap':
      return copyOf(newProjectCopy).stepGsap
    case 'commit':
      return copyOf(newProjectCopy).stepCommit
  }
}
