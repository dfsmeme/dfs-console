import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import {
  copyOf,
  EDIT_FILE,
  EditDoc,
  EMPTY_EDIT,
  editEnd,
  editProblem,
  editText,
  readEdit,
  readWebVideo,
  type ToolFileWrite,
  WEB_ENTRY,
  WEB_VIDEO_META,
  type WebVideo,
} from '@dfs/contracts'
import { writeAtomically } from '../atomic-write.ts'
import { editCopy } from '../copy/edit.ts'

export const NO_EDIT = 'none'
const META = new RegExp(`<meta\\b(?=[^>]*\\bname\\s*=\\s*["']?${WEB_VIDEO_META}\\b)[^>]*>`, 'i')
const DURATION = /(\bduration\s*=\s*)[\d.]+/i

const say = () => copyOf(editCopy)

export type LoadedEdit = { ok: true; doc: EditDoc; revision: string } | { ok: false; error: string; revision: string }

export interface EditWrite {
  revision: string
  doc: unknown
  duration?: number | null
}

export interface EditRecord {
  prefix: string
  files: ToolFileWrite[]
}

export type SavedEdit =
  | { ok: true; doc: EditDoc; revision: string; video: WebVideo; extended: boolean }
  | { ok: false; conflict: boolean; error: string }

export function editRevision(text: string) {
  return createHash('sha256').update(text).digest('hex').slice(0, 16)
}

export async function loadEdit(engineDir: string): Promise<LoadedEdit> {
  let text: string
  try {
    text = await readFile(path.join(engineDir, EDIT_FILE), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { ok: true, doc: EMPTY_EDIT, revision: NO_EDIT }
    return { ok: false, error: (error as Error).message, revision: NO_EDIT }
  }
  return { ...readEdit(text), revision: editRevision(text) }
}

export async function loadVideo(engineDir: string) {
  const html = await readFile(path.join(engineDir, WEB_ENTRY), 'utf8').catch(() => '')
  const read = readWebVideo(html)
  return read.ok ? { ok: true as const, html, video: read.video } : read
}

export function withDuration(html: string, seconds: number) {
  const shown = html.replace(/<!--[\s\S]*?-->/g, (text) => text.replace(/[^\n]/g, ' '))
  const found = META.exec(shown)
  if (!found) return html
  const tag = html.slice(found.index, found.index + found[0].length)
  return html.slice(0, found.index) + tag.replace(DURATION, `$1${seconds}`) + html.slice(found.index + tag.length)
}

const waiting = new Map<string, Promise<unknown>>()

function inTurn<T>(dir: string, run: () => Promise<T>): Promise<T> {
  const next = (waiting.get(dir) ?? Promise.resolve()).then(run, run)
  const settled = next.catch(() => {})
  waiting.set(dir, settled)
  void settled.then(() => {
    if (waiting.get(dir) === settled) waiting.delete(dir)
  })
  return next
}

export function saveEdit(engineDir: string, write: EditWrite, record?: EditRecord): Promise<SavedEdit> {
  return inTurn(engineDir, async () => {
    const now = await loadEdit(engineDir)
    if (now.revision !== write.revision) return { ok: false, conflict: true, error: say().conflict }
    const parsed = EditDoc.safeParse(write.doc)
    if (!parsed.success) return { ok: false, conflict: false, error: editProblem(parsed.error, write.doc) }
    const page = await loadVideo(engineDir)
    if (!page.ok) return { ok: false, conflict: false, error: page.error }
    const doc = parsed.data
    const text = editText(doc)
    const recordOf = (name: string) => (record ? { path: `${record.prefix}${name}`, files: record.files } : undefined)
    const end = Math.ceil(editEnd(doc) * page.video.fps - 1e-3) / page.video.fps
    const wanted = Math.max(write.duration ?? page.video.duration, 1 / page.video.fps)
    const duration = Math.round(Math.max(wanted, end) * 1000) / 1000
    const extended = Math.abs(duration - page.video.duration) > 1e-6
    if (extended) {
      const html = withDuration(page.html, duration)
      const read = readWebVideo(html)
      if (!read.ok || read.video.duration !== duration) return { ok: false, conflict: false, error: say().noDuration }
      await writeAtomically(path.join(engineDir, WEB_ENTRY), html, recordOf(WEB_ENTRY))
    }
    if (editRevision(text) !== now.revision)
      await writeAtomically(path.join(engineDir, EDIT_FILE), text, recordOf(EDIT_FILE))
    return { ok: true, doc, revision: editRevision(text), video: { ...page.video, duration }, extended }
  })
}
