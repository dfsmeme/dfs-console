import { useSyncExternalStore } from 'react'
import { appUrl } from '@/lib/app-url'

export interface ViteError {
  message: string
  id?: string
  frame?: string
  loc?: { file?: string; line: number; column: number }
}

export interface CompileError {
  key: string
  file: string | null
  line: number | null
  column: number | null
  message: string
  frame: string | null
}

function withoutQuery(file: string) {
  const index = file.search(/[?#]/)
  return index < 0 ? file : file.slice(0, index)
}

const MESSAGE_POSITION = /╭─\[\s*[^\n]*?:(\d+):(\d+)\s*\]/

function positionOf(err: ViteError) {
  if (err.loc) return { line: err.loc.line, column: err.loc.column }
  const match = MESSAGE_POSITION.exec(err.message)
  return match ? { line: Number(match[1]), column: Number(match[2]) } : { line: null, column: null }
}

export function toCompileError(err: ViteError): CompileError {
  const rawFile = err.loc?.file ?? err.id ?? null
  const file = rawFile ? withoutQuery(rawFile) : null
  const frame = err.frame?.trim() ? err.frame.replace(/^\n+|\s+$/g, '') : null
  const { line, column } = positionOf(err)
  return {
    key: file ?? err.message,
    file,
    line,
    column,
    message: err.message.trim(),
    frame,
  }
}

export function displayPath(file: string, repoDir: string) {
  const prefix = repoDir.endsWith('/') ? repoDir : `${repoDir}/`
  return file.startsWith(prefix) ? file.slice(prefix.length) : file
}

export function readableMessage(message: string, file: string | null, repoDir: string) {
  if (!file) return message
  const shown = displayPath(file, repoDir)
  return message.replace(/(?:\.\.\/)+[^\s"'`:\]]+/g, (relative) => {
    const tail = relative.replace(/^(?:\.\.\/)+/, '')
    return file.endsWith(`/${tail}`) ? shown : relative
  })
}

export function moduleCheckUrl(file: string, now = Date.now()) {
  return `${appUrl(`@fs${file}`)}?import&t=${now}`
}

const errors = new Map<string, { error: CompileError; seq: number }>()
let seq = 0
let snapshot: CompileError[] = []
const listeners = new Set<() => void>()

function publish() {
  snapshot = [...errors.values()].map((entry) => entry.error)
  for (const listener of listeners) listener()
}

export function recordCompileError(error: CompileError) {
  seq += 1
  errors.set(error.key, { error, seq })
  publish()
}

async function stillBroken(error: CompileError) {
  if (!error.file?.startsWith('/')) return false
  try {
    const res = await fetch(moduleCheckUrl(error.file), { cache: 'no-store' })
    await res.body?.cancel()
    return !res.ok
  } catch {
    return true
  }
}

export async function recheckCompileErrors() {
  const pending = [...errors.entries()]
  if (pending.length === 0) return
  const results = await Promise.all(
    pending.map(async ([key, entry]) => ({ key, entry, broken: await stillBroken(entry.error) })),
  )
  let changed = false
  for (const { key, entry, broken } of results) {
    if (broken || errors.get(key)?.seq !== entry.seq) continue
    errors.delete(key)
    changed = true
  }
  if (changed) publish()
}

if (import.meta.hot) {
  import.meta.hot.on('vite:error', (payload) => recordCompileError(toCompileError(payload.err)))
  import.meta.hot.on('vite:afterUpdate', () => {
    void recheckCompileErrors()
  })
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useCompileErrors() {
  return useSyncExternalStore(subscribe, () => snapshot)
}
