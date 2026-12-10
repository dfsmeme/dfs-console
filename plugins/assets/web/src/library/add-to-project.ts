import {
  type AddProjectAssetResponse,
  type AssetPlace,
  type AssetPlacesResponse,
  copyOf,
  defaultAssetPath,
  isAssetPath,
  type PathTaken,
  type PullMethod,
  REFERENCES_DIR,
  referenceAssetPath,
} from '@dfs/contracts'
import { addToProjectCopy } from '../copy/library/add-to-project'

export type PullState = 'pulling' | 'pulled' | { error: string }

export type AddFlow =
  | { step: 'form'; busy: boolean; error: string | null; taken: PathTaken | null }
  | { step: 'done'; title: string; path: string; pull: PullState; method: PullMethod | null }

export interface PullEvent {
  path: string
  pulled: boolean
  method?: PullMethod | null
  error: string | null
}

export type AddView = 'here' | 'form' | 'done'

export const ADD_FORM: AddFlow = { step: 'form', busy: false, error: null, taken: null }
export const ADD_BUSY: AddFlow = { step: 'form', busy: true, error: null, taken: null }

export const BAD_PATH = (): string => copyOf(addToProjectCopy).badPath
export const TAKEN_NOTE = (): string => copyOf(addToProjectCopy).pathTaken

export const PULLING_NOTE = (): string => copyOf(addToProjectCopy).pulling
export const PULLED_NOTE = (): string => copyOf(addToProjectCopy).pulled
export const OTHER_DISK_NOTE = (): string => copyOf(addToProjectCopy).pulledNote

export const REFERENCES_TARGET = `:${REFERENCES_DIR}`
export const REFERENCES_LABEL = (): string => copyOf(addToProjectCopy).referencesHint(REFERENCES_DIR)

const EXTRA_COPY: Record<PullMethod, boolean> = { reflink: false, link: false, copy: true, download: true }

export function addFlowAfter(result: AddProjectAssetResponse, projectName: string | null): AddFlow {
  if (!result.ok) {
    if (result.taken) return { step: 'form', busy: false, error: null, taken: result.taken }
    return { step: 'form', busy: false, error: result.error, taken: null }
  }
  const added = projectName ? copyOf(addToProjectCopy).addedTo(projectName) : copyOf(addToProjectCopy).addedHere
  const listed = projectName ? copyOf(addToProjectCopy).alreadyIn(projectName) : copyOf(addToProjectCopy).alreadyHere
  return {
    step: 'done',
    title: result.added ? added : listed,
    path: result.path,
    pull: result.pulled ? 'pulled' : 'pulling',
    method: result.method ?? null,
  }
}

export function pullAfter(flow: AddFlow, event: PullEvent): AddFlow {
  if (flow.step !== 'done' || flow.pull !== 'pulling' || flow.path !== event.path) return flow
  return {
    ...flow,
    pull: event.pulled ? 'pulled' : { error: event.error ?? copyOf(addToProjectCopy).unknownReason },
    method: event.method ?? flow.method,
  }
}

export function pullNote(pull: PullState, method: PullMethod | null = null) {
  if (pull === 'pulling') return PULLING_NOTE()
  if (pull === 'pulled')
    return method && EXTRA_COPY[method] ? copyOf(addToProjectCopy).pulledWithNote(PULLED_NOTE()) : PULLED_NOTE()
  return copyOf(addToProjectCopy).pullFailed(pull.error)
}

export function takenQuestion(taken: PathTaken) {
  return copyOf(addToProjectCopy).takenQuestion(taken.path, taken.renamed)
}

export function addView(flow: AddFlow, inProject: boolean, copying: boolean): AddView {
  if (flow.step === 'done') return 'done'
  return inProject && !copying ? 'here' : 'form'
}

export function addPathError(path: string) {
  return isAssetPath(path) ? null : BAD_PATH()
}

export function pathTakenNote(path: string, taken: ReadonlySet<string> | null) {
  return taken?.has(path) ? TAKEN_NOTE() : null
}

export function canAdd(flow: AddFlow, path: string, taken: ReadonlySet<string> | null) {
  return flow.step === 'form' && !flow.busy && flow.taken === null && taken !== null && addPathError(path) === null
}

export function chosenPlace(places: AssetPlacesResponse | null, dir: string | null): AssetPlace | null {
  const list = places?.places ?? []
  return list.find((place) => place.dir === (dir ?? places?.current)) ?? list[0] ?? null
}

export function takenPaths(refs: readonly string[] | null, places: AssetPlacesResponse | null) {
  return refs && places ? new Set([...refs, ...places.taken]) : null
}

export function suggestedPath(
  asset: { name: string; ext: string; folderPath?: string | null },
  target: string,
  place: AssetPlace | null,
  taken: ReadonlySet<string> | null,
) {
  if (target === REFERENCES_TARGET) return referenceAssetPath(asset)
  return taken ? defaultAssetPath(asset, place?.folder ?? '', taken) : ''
}

export function diskNote(sameDisk: boolean | null) {
  return sameDisk === false ? OTHER_DISK_NOTE() : null
}

export function topFolder(folderPath: string | null) {
  if (!folderPath?.includes('/')) return null
  return folderPath.slice(0, folderPath.indexOf('/'))
}

export function folderSegments(folderPath: string) {
  const parts = folderPath.split('/')
  return parts.slice(0, -1).map((name, index) => ({ name, folder: parts.slice(0, index + 1).join('/') }))
}

export interface FolderMember {
  id: string
  name: string
  ext: string
  folderPath: string | null
}

export interface BatchPlan<T extends FolderMember> {
  add: { asset: T; path: string }[]
  listed: T[]
}

export function batchPlan<T extends FolderMember>(
  members: readonly T[],
  refs: readonly { assetId: string }[],
): BatchPlan<T> {
  const listedIds = new Set(refs.map((ref) => ref.assetId))
  return {
    add: members
      .filter((member) => !listedIds.has(member.id))
      .map((asset) => ({ asset, path: referenceAssetPath(asset) })),
    listed: members.filter((member) => listedIds.has(member.id)),
  }
}

export interface BatchFailure {
  name: string
  error: string
}

export interface BatchOutcome {
  added: string[]
  existing: number
  listed: number
  failed: BatchFailure[]
}

export const EMPTY_OUTCOME: BatchOutcome = { added: [], existing: 0, listed: 0, failed: [] }

export function outcomeAfter(outcome: BatchOutcome, name: string, result: AddProjectAssetResponse): BatchOutcome {
  if (!result.ok) return { ...outcome, failed: [...outcome.failed, { name, error: result.error }] }
  if (!result.added) return { ...outcome, existing: outcome.existing + 1 }
  return { ...outcome, added: [...outcome.added, result.path] }
}

export function batchSummary(outcome: BatchOutcome) {
  const parts = [copyOf(addToProjectCopy).addedCount(outcome.added.length)]
  const skipped = outcome.listed + outcome.existing
  if (skipped) parts.push(copyOf(addToProjectCopy).skippedCount(skipped))
  if (outcome.failed.length) parts.push(copyOf(addToProjectCopy).failedCount(outcome.failed.length))
  return parts.join(copyOf(addToProjectCopy).sep)
}

export function folderNote(folder: string, members: number, listed: number) {
  return listed >= members ? copyOf(addToProjectCopy).folderAllThere(folder, members) : null
}

export function batchQuestion(count: number) {
  return copyOf(addToProjectCopy).batchQuestion(count)
}
