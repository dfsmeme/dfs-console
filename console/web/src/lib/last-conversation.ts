const KEY = 'dfs-last-conversation'

export interface LastConversation {
  projectId: string
  threadId: string | null
}

let memory: LastConversation | null | undefined

function isLastConversation(value: unknown): value is LastConversation {
  if (!value || typeof value !== 'object') return false
  const { projectId, threadId } = value as Record<string, unknown>
  return typeof projectId === 'string' && (threadId === null || typeof threadId === 'string')
}

export function rememberConversation(conversation: LastConversation | null) {
  memory = conversation
  try {
    if (conversation) sessionStorage.setItem(KEY, JSON.stringify(conversation))
    else sessionStorage.removeItem(KEY)
  } catch {}
}

export function lastConversation(): LastConversation | null {
  if (memory !== undefined) return memory
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? 'null')
    memory = isLastConversation(parsed) ? parsed : null
  } catch {
    memory = null
  }
  return memory
}
