import { bothOf, comma, copyOf, type LocalizedText, listSeparator, localized } from '@dfs/contracts'
import type { FileKind } from './api.ts'
import { effectsCopy } from './copy/effects.ts'
import { firstSentence } from './sentence.ts'

export const EFFECT_NAME_LIMIT = 60
export const EFFECT_DESCRIPTION_LIMIT = 20000
export const EFFECT_UNBUILDABLE_LIMIT = 500
export const EFFECT_LINKS_LIMIT = 10
export const EFFECT_LINK_LIMIT = 2000
export const EFFECT_PASTED_LIMIT = 100_000
export const EFFECT_ORIGINALS_BYTES_LIMIT = 500_000_000
export const EFFECT_ORIGINALS_LIMIT = 2000
export const EFFECT_FILE_TEXT_LIMIT = 1_000_000
export const EFFECT_FILES_LIMIT = 60
export const EFFECT_FILES_BYTES_LIMIT = 50_000_000
export const EFFECT_DURATION_MIN = 1
export const EFFECT_DURATION_MAX = 30
export const EFFECT_DURATION_DEFAULT = 6
export const EFFECT_ENTRY = 'effect.js'
export const EFFECT_STYLE = 'effect.css'
export const EFFECT_WIDTH = 1080
export const EFFECT_HEIGHT = 1920
export const EFFECT_FPS = 30
export const PASTED_FILE = '\u8d34\u7684\u6587\u5b57.md'
export const LINKS_FILE = '\u94fe\u63a5.md'
export const NOTE_FILE = '\u52a9\u624b\u7684\u8bf4\u660e.md'

export type EffectAuthor = 'owner' | 'assistant'

export type EffectAction = 'create' | 'curate' | 'revise' | 'edit' | 'restore' | 'delete'

export interface EffectFile {
  path: string
  hash: string
  size: number
  kind: FileKind
}

export interface EffectOrigin {
  kind: 'owner' | 'project'
  project: string | null
  thread: string | null
}

export interface EffectState {
  name: string
  description: string
  duration: number
  unbuildable: string | null
  links: string[]
  origin: EffectOrigin
  originals: EffectFile[]
  files: EffectFile[]
  demo: { hash: string; size: number } | null
  cover: { hash: string; size: number } | null
}

export interface EffectBrief {
  id: string
  name: string
  summary: string
  cover: boolean
  demo: boolean
  unbuildable: boolean
  version: number
  updatedAt: number
  revising: boolean
}

export interface EffectDetail {
  id: string
  version: number
  createdAt: number
  updatedAt: number
  deleted: boolean
  state: EffectState
  revising: EffectDraftBrief | null
}

export interface EffectThread {
  id: string
  title: string
  link: string
}

export interface EffectDraftBrief {
  id: string
  kind: 'new' | 'revise'
  name: string
  base: number | null
  thread: EffectThread | null
  cover: boolean
  updatedAt: number
}

export interface EffectDraftDetail extends EffectDraftBrief {
  state: EffectState
  frames: number
}

export interface EffectChange {
  name?: { from: string; to: string }
  description?: boolean
  duration?: { from: number; to: number }
  unbuildable?: boolean
  files?: { added: string[]; removed: string[]; changed: string[] }
  originals?: { added: string[]; removed: string[] }
  demo?: boolean
  restoredFrom?: number
}

export interface EffectVersionInfo {
  version: number
  at: number
  by: EffectAuthor
  action: EffectAction
  changes: EffectChange
}

export interface EffectsResponse {
  effects: EffectBrief[]
  drafts: EffectDraftBrief[]
}

export type EffectResult = { ok: true; effect: EffectDetail } | { ok: false; error: string; current?: EffectDetail }

export type EffectDraftResult = { ok: true; draft: EffectDraftDetail } | { ok: false; error: string }

export interface EffectVersionsResponse {
  ok: boolean
  versions: EffectVersionInfo[]
}

export type EffectVersionResult =
  | { ok: true; version: EffectVersionInfo; state: EffectState }
  | { ok: false; error: string }

export interface EffectCreateBody {
  name: string
  links: string[]
  pasted: string
  folder: string | null
}

export const EFFECT_ACTION_NAMES: Record<EffectAction, LocalizedText> = {
  create: bothOf(effectsCopy, 'create'),
  curate: bothOf(effectsCopy, 'curate'),
  revise: bothOf(effectsCopy, 'revise'),
  edit: bothOf(effectsCopy, 'edit'),
  restore: bothOf(effectsCopy, 'restore'),
  delete: bothOf(effectsCopy, 'delete'),
}

export function describeEffectChange(info: Pick<EffectVersionInfo, 'action' | 'changes'>) {
  const { changes } = info
  if (changes.restoredFrom) return copyOf(effectsCopy).restoredFrom(changes.restoredFrom)
  const parts: string[] = []
  if (changes.name) parts.push(copyOf(effectsCopy).nameChange(changes.name.from, changes.name.to))
  if (changes.description) parts.push(copyOf(effectsCopy).description)
  if (changes.duration) parts.push(copyOf(effectsCopy).durationChange(changes.duration.from, changes.duration.to))
  if (changes.unbuildable) parts.push(copyOf(effectsCopy).buildable)
  const files = changes.files
  if (files) {
    const counts = [
      files.added.length ? copyOf(effectsCopy).addedCount(files.added.length) : '',
      files.removed.length ? copyOf(effectsCopy).removedCount(files.removed.length) : '',
      files.changed.length ? copyOf(effectsCopy).changedCount(files.changed.length) : '',
    ].filter(Boolean)
    if (counts.length) parts.push(copyOf(effectsCopy).code(counts.join(listSeparator())))
  }
  if (changes.originals) parts.push(copyOf(effectsCopy).originals)
  if (changes.demo && !files) parts.push(copyOf(effectsCopy).demo)
  const head = localized(EFFECT_ACTION_NAMES[info.action])
  return parts.length ? copyOf(effectsCopy).headParts(head, parts.join(comma())) : head
}

export function originLine(origin: EffectOrigin) {
  if (origin.kind === 'owner') return copyOf(effectsCopy).fromOwner
  const where = [
    origin.project ? copyOf(effectsCopy).projectNamed(origin.project) : '',
    origin.thread ? copyOf(effectsCopy).threadNamed(origin.thread) : '',
  ]
  return copyOf(effectsCopy).savedFrom(where.filter(Boolean).join(copyOf(effectsCopy).whereJoin))
}

const WHAT_IT_IS = /^(?:#+\s*)?[*_]*\u662f\u4ec0\u4e48[*_]*\s*[:\uff1a]?\s*(.*)$/

function plainLine(line: string) {
  return line
    .replace(/^(?:#+|>|[-*+]|\d+\.)\s+/, '')
    .replace(/[*_`]+/g, '')
    .trim()
}

export function effectSummary(description: string, limit = 80) {
  const lines = description
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const at = lines.findIndex((line) => WHAT_IT_IS.test(line))
  if (at >= 0) {
    const rest = WHAT_IT_IS.exec(lines[at] as string)?.[1]?.trim()
    const text = rest ? rest : (lines[at + 1] ?? '')
    return firstSentence(plainLine(text), limit)
  }
  const first = lines.find((line) => !line.startsWith('#')) ?? ''
  return firstSentence(plainLine(first), limit)
}
