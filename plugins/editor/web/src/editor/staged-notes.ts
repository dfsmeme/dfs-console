import { COMPOSE_TEXT_LIMIT, copyOf, VIEW_IMAGE_LIMIT } from '@dfs/contracts'
import { useSyncExternalStore } from 'react'
import type { Box } from '@/pick/layers'
import { stagedNotesAgentText } from '../agent-text/editor/staged-notes'
import { stagedNotesCopy } from '../copy/editor/staged-notes'

export type StagedImage = { data: string; mimeType: 'image/jpeg' }

export type StagedSource =
  | { kind: 'moment' }
  | { kind: 'pick'; name: string; at: string | null; box: Box | null }
  | { kind: 'clip'; title: string; lines: readonly string[] }
  | { kind: 'motion'; id: string; text: string; range: string; effect: { id: string; name: string } | null }

export interface StagedComposition {
  id: string
  width: number
  height: number
  fps: number
}

export interface StagedNote {
  id: number
  composition: StagedComposition
  frame: number
  where: string | null
  short: string | null
  time: string
  request: string
  source: StagedSource
  image: StagedImage | null
}

export type StagedDraft = Omit<StagedNote, 'id'>

const STORAGE_PREFIX = 'dfs-editor:staged:'

function storageKey() {
  return `${STORAGE_PREFIX}${window.location.pathname}`
}

function isNote(value: unknown): value is StagedNote {
  if (!value || typeof value !== 'object') return false
  const note = value as Partial<StagedNote>
  return (
    typeof note.id === 'number' &&
    typeof note.frame === 'number' &&
    typeof note.request === 'string' &&
    typeof note.time === 'string' &&
    typeof note.composition?.id === 'string' &&
    typeof note.composition.fps === 'number' &&
    typeof note.source?.kind === 'string'
  )
}

export function parseStaged(raw: string | null): StagedNote[] {
  if (!raw) return []
  try {
    const value = JSON.parse(raw) as unknown
    return Array.isArray(value) ? sortStaged(value.filter(isNote)) : []
  } catch {
    return []
  }
}

export function sortStaged(notes: readonly StagedNote[]): StagedNote[] {
  return [...notes].sort((a, b) => a.frame - b.frame || a.id - b.id)
}

function load(): StagedNote[] {
  try {
    return parseStaged(sessionStorage.getItem(storageKey()))
  } catch {
    return []
  }
}

export function serializeStaged(notes: readonly StagedNote[], withImages: boolean) {
  return JSON.stringify(withImages ? notes : notes.map((note) => ({ ...note, image: null })))
}

function save(notes: readonly StagedNote[]) {
  try {
    if (notes.length === 0) {
      sessionStorage.removeItem(storageKey())
      return
    }
    try {
      sessionStorage.setItem(storageKey(), serializeStaged(notes, true))
    } catch {
      sessionStorage.setItem(storageKey(), serializeStaged(notes, false))
    }
  } catch {}
}

let staged: readonly StagedNote[] = load()
const listeners = new Set<() => void>()

function update(next: readonly StagedNote[]) {
  staged = next
  save(next)
  for (const listener of listeners) listener()
}

export function stageNote(draft: StagedDraft, image?: Promise<StagedImage | null>) {
  const id = staged.reduce((max, note) => Math.max(max, note.id), 0) + 1
  update(sortStaged([...staged, { ...draft, request: draft.request.trim(), id }]))
  void image
    ?.catch(() => null)
    .then((found) => {
      if (found && staged.some((note) => note.id === id))
        update(staged.map((note) => (note.id === id ? { ...note, image: found } : note)))
    })
  return id
}

export function removeStaged(id: number) {
  update(staged.filter((note) => note.id !== id))
}

export function clearStaged(ids: readonly number[]) {
  const sent = new Set(ids)
  update(staged.filter((note) => !sent.has(note.id)))
}

export function stagedNotes() {
  return staged
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useStagedNotes() {
  return useSyncExternalStore(subscribe, stagedNotes)
}

export function firstSentence(text: string) {
  const line = text.trim().split('\n')[0] ?? ''
  const end = line.search(/[\u3002\uff01\uff1f\uff1b!?;]/)
  return end > 0 ? line.slice(0, end) : line
}

function secondsOf(note: StagedNote) {
  return (note.frame / (note.composition.fps || 30)).toFixed(2)
}

function sourceLines(note: StagedNote) {
  const say = copyOf(stagedNotesAgentText)
  const { source } = note
  if (source.kind === 'moment') return [say.moment]
  if (source.kind === 'pick') return [source.at ? say.pick(source.name, source.at) : say.pickNoCode(source.name)]
  if (source.kind === 'motion') return motionLines(source)
  return [say.clip(source.title), ...source.lines.map((line) => `   ${line}`)]
}

export function motionLines(source: Extract<StagedSource, { kind: 'motion' }>) {
  const say = copyOf(stagedNotesAgentText)
  return [
    say.motion(source.id, source.range),
    say.motionText(source.text.replace(/\s*\n\s*/g, ' ')),
    ...(source.effect ? [say.effect(source.effect.name, source.effect.id)] : []),
  ]
}

export function imagedNotes(notes: readonly StagedNote[]) {
  return notes.slice(0, VIEW_IMAGE_LIMIT)
}

export type StagedText = { ok: true; title: string; text: string } | { ok: false; error: string }

export function stagedText(notes: readonly StagedNote[], imaged: ReadonlySet<number>): StagedText {
  const say = copyOf(stagedNotesAgentText)
  const compositions = new Set(notes.map((note) => note.composition.id))
  const shared = compositions.size === 1 ? [...compositions][0] : null
  const lines = notes.map((note, index) => {
    const where = note.where ?? note.short ?? ''
    const head = say.head(index + 1, where, note.time, secondsOf(note))
    const composition = shared === null ? say.inComposition(note.composition.id) : ''
    return [`${head}${composition}`, ...sourceLines(note), say.request(note.request.replace(/\s*\n\s*/g, ' '))].join(
      '\n',
    )
  })
  const withImage = notes.flatMap((note, index) => (imaged.has(note.id) ? [index + 1] : []))
  const without = notes.flatMap((note, index) => (imaged.has(note.id) ? [] : [index + 1]))
  const images = [
    withImage.length ? say.images(withImage.map((item, index) => say.image(index + 1, item)).join(say.separator)) : '',
    without.length ? say.noImages(without.join(say.listSeparator)) : '',
  ]
    .filter(Boolean)
    .join('\n')
  const named = notes.some((note) => note.source.kind === 'motion' && note.source.effect)
  const text = [
    named ? `${say.intro}${say.effectIntro}` : say.intro,
    shared === null ? '' : say.composition(shared),
    lines.join('\n'),
    images,
  ]
    .filter(Boolean)
    .join('\n\n')
  if (text.length > COMPOSE_TEXT_LIMIT) return { ok: false, error: copyOf(stagedNotesCopy).tooLong }
  return { ok: true, title: copyOf(stagedNotesCopy).title(notes.length), text }
}
