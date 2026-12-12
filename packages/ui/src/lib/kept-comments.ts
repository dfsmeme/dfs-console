import { pluginId } from './plugin-page'

export interface CommentEffect {
  id: string
  name: string
}

export interface Comment {
  id: number
  targets: readonly string[]
  text: string
  effect?: CommentEffect | null
}

export type CommentDraft = Omit<Comment, 'id'>

function storageKey() {
  return `dfs-${pluginId()}:comments:${window.location.pathname}`
}

function isComment(value: unknown): value is Comment {
  if (!value || typeof value !== 'object') return false
  const comment = value as Partial<Comment>
  return (
    typeof comment.id === 'number' &&
    typeof comment.text === 'string' &&
    Array.isArray(comment.targets) &&
    comment.targets.every((id) => typeof id === 'string')
  )
}

export function parseKept(raw: string | null): Comment[] {
  if (!raw) return []
  try {
    const value = JSON.parse(raw) as unknown
    return Array.isArray(value) ? value.filter(isComment) : []
  } catch {
    return []
  }
}

export function readKept(): Comment[] {
  try {
    return parseKept(sessionStorage.getItem(storageKey()))
  } catch {
    return []
  }
}

export function writeKept(comments: readonly Comment[]) {
  try {
    if (comments.length) sessionStorage.setItem(storageKey(), JSON.stringify(comments))
    else sessionStorage.removeItem(storageKey())
  } catch {}
}

export function nextCommentId(comments: readonly Comment[]) {
  return comments.reduce((max, comment) => Math.max(max, comment.id), 0) + 1
}
