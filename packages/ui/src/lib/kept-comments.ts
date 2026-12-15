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

export function legacyKey() {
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
