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
  type RemoveProjectAssetResponse,
  referenceAssetPath,
} from '@dfs/contracts'
import { addToProjectCopy } from '../copy/library/add-to-project'

type RemovedFile = Extract<RemoveProjectAssetResponse, { ok: true }>['file']

export type PullState = 'pulling' | 'pulled' | { error: string }

export interface AddForm {
  busy: boolean
  error: string | null
  taken: PathTaken | null
}

export interface PullEvent {
  path: string
  pulled: boolean
  method?: PullMethod | null
  error: string | null
}

export interface Pull {
  state: PullState
  method: PullMethod | null
}

export type AssetMark = 'added' | 'used'

export const ADD_FORM: AddForm = { busy: false, error: null, taken: null }
export const ADD_BUSY: AddForm = { busy: true, error: null, taken: null }

export const BAD_PATH = (): string => copyOf(addToProjectCopy).badPath
export const TAKEN_NOTE = (): string => copyOf(addToProjectCopy).pathTaken

export const PULLING_NOTE = (): string => copyOf(addToProjectCopy).pulling
export const PULLED_NOTE = (): string => copyOf(addToProjectCopy).pulled
export const OTHER_DISK_NOTE = (): string => copyOf(addToProjectCopy).pulledNote

export const REFERENCES_TARGET = `:${REFERENCES_DIR}`
export const REFERENCES_LABEL = (): string => copyOf(addToProjectCopy).referencesHint(REFERENCES_DIR)

const EXTRA_COPY: Record<PullMethod, boolean> = { reflink: false, link: false, copy: true, download: true }

export function formAfter(result: Extract<AddProjectAssetResponse, { ok: false }>): AddForm {
  return result.taken
    ? { busy: false, error: null, taken: result.taken }
    : { busy: false, error: result.error, taken: null }
}

export function addedTitle(added: boolean, projectName: string | null) {
  const copy = copyOf(addToProjectCopy)
  if (added) return projectName ? copy.addedTo(projectName) : copy.addedHere
  return projectName ? copy.alreadyIn(projectName) : copy.alreadyHere
}

export function removedNote(path: string, file: RemovedFile) {
  return file === 'kept' ? copyOf(addToProjectCopy).fileKept(path) : null
}

export function pullOf(event: PullEvent): Pull {
  return {
    state: event.pulled ? 'pulled' : { error: event.error ?? copyOf(addToProjectCopy).unknownReason },
    method: event.method ?? null,
  }
}

export function assetMark(
  id: string,
  listed: ReadonlyMap<string, readonly string[]> | null,
  used: ReadonlySet<string>,
): AssetMark | null {
  if (listed?.has(id)) return 'added'
  return listed && used.has(id) ? 'used' : null
}

export function pathsByAsset(refs: readonly { assetId: string; path: string }[]) {
  const paths = new Map<string, string[]>()
  for (const ref of refs) paths.set(ref.assetId, [...(paths.get(ref.assetId) ?? []), ref.path])
  return paths
}

export function pullNote(pull: PullState, method: PullMethod | null = null) {
  if (pull === 'pulling') return PULLING_NOTE()
  if (pull === 'pulled')
    return method && EXTRA_COPY[method] ? copyOf(addToProjectCopy).pulledWithNote(PULLED_NOTE()) : PULLED_NOTE()
  return copyOf(addToProjectCopy).pullFailed(pull.error)
}

export function takenQuestion(taken: PathTaken) {
  return copyOf(addToProjectCopy).takenQuestion(taken.path)
}

export function addPathError(path: string) {
  return isAssetPath(path) ? null : BAD_PATH()
}

export function pathTakenNote(path: string, taken: ReadonlySet<string> | null) {
  return taken?.has(path) ? TAKEN_NOTE() : null
}

export function canAdd(form: AddForm, path: string, taken: ReadonlySet<string> | null) {
  return !form.busy && form.taken === null && taken !== null && addPathError(path) === null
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
