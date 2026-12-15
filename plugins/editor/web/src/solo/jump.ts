import { copyOf, EDITOR_SHOT_PARAM, listSeparator } from '@dfs/contracts'
import { PLACE_PARAMS } from '@/timeline/place'
import { isSelectable, type PathOf } from '@/timeline/references'
import type { TimelineItem, Track } from '@/timeline/tracks'
import { matchUse } from '@/timeline/use-key'
import { jumpCopy } from '../copy/solo/jump'

export const FILE_PARAM = 'file'
export const USE_PARAM = 'use'
export const JUMP_PARAMS: readonly string[] = [FILE_PARAM, USE_PARAM, EDITOR_SHOT_PARAM, 'review', ...PLACE_PARAMS]

const CODE_FILE = /\.(tsx?|jsx?|mjs|cjs|json|css|html|md|py|sh)$/i
const LINE_SUFFIX = /(?::\d+){1,2}$/
const PATH_LIKE = /[/.]/
const SHOWN_PARAMS_LIMIT = 3

export interface FileJump {
  file: string
  use: string | null
}

export interface JumpParams {
  jump: FileJump | null
  note: string | null
  consumed: string[]
}

function baseName(path: string) {
  return path.slice(path.lastIndexOf('/') + 1)
}

function codeFileNote(path: string) {
  return copyOf(jumpCopy).cantOpenCode(baseName(path))
}

function paramText(key: string, value: string) {
  return value ? `${key}=${value}` : key
}

export function readJumpParams(
  params: Readonly<Record<string, string>>,
  ignored: ReadonlySet<string> = new Set(),
): JumpParams {
  const keys = Object.keys(params).filter((key) => !ignored.has(key))
  const unknown = keys.filter((key) => !JUMP_PARAMS.includes(key))
  const file = params[FILE_PARAM] || null
  const use = params[USE_PARAM] || null
  const bareFile = unknown.find((key) => !params[key] && PATH_LIKE.test(key)) ?? null
  const code = [file, bareFile].find((path) => path && CODE_FILE.test(path.replace(LINE_SUFFIX, '')))
  if (code) return { jump: null, note: codeFileNote(code.replace(LINE_SUFFIX, '')), consumed: keys }
  if (file) return { jump: { file, use }, note: null, consumed: keys }
  if (unknown.length) {
    const shown = unknown.slice(0, SHOWN_PARAMS_LIMIT).map((key) => paramText(key, params[key] ?? ''))
    const more = unknown.length > SHOWN_PARAMS_LIMIT ? copyOf(jumpCopy).andMore(unknown.length) : ''
    return {
      jump: null,
      note: copyOf(jumpCopy).badParams(shown.join(listSeparator()), more),
      consumed: keys,
    }
  }
  if (use) return { jump: null, note: copyOf(jumpCopy).noFile, consumed: keys }
  return { jump: null, note: null, consumed: [] }
}

export function publicPathOf(publicDir: string, repoPath: string) {
  const prefix = publicDir ? `${publicDir}/` : ''
  return repoPath.startsWith(prefix) ? repoPath.slice(prefix.length) : null
}

export function usesOf(publicDir: string, repoPath: string) {
  const direct = publicPathOf(publicDir, repoPath)
  return new Set(direct ? [direct] : [])
}

export function findFileUse(tracks: readonly Track[], files: ReadonlySet<string>, pathOf: PathOf): TimelineItem | null {
  const items = tracks

    .flatMap((track) => track.items)
    .filter((item) => isSelectable(item) && files.has(pathOf(item.src) ?? ''))
    .sort((a, b) => Number(a.sound) - Number(b.sound) || a.from - b.from || a.to - b.to)
  return items[0] ?? null
}

export function findUse(tracks: readonly Track[], use: string): TimelineItem | null {
  const items = tracks.flatMap((track) => track.items).filter(isSelectable)
  return matchUse(items, use)
}

export function findJumpTarget(
  tracks: readonly Track[],
  files: ReadonlySet<string>,
  pathOf: PathOf,
  use: string | null,
): TimelineItem | null {
  return (use ? findUse(tracks, use) : null) ?? findFileUse(tracks, files, pathOf)
}

export function jumpMissNote(file: string, exists: boolean | null) {
  return exists === false ? copyOf(jumpCopy).notFound(file) : copyOf(jumpCopy).unused(file)
}
