export const CONSOLE_EVENTS_PATH = '/api/events'
export const THREAD_GONE_CLOSE_CODE = 4404

export function threadEventsPath(threadId: string, afterSeq = 0) {
  const path = `/api/threads/${encodeURIComponent(threadId)}/events`
  return afterSeq > 0 ? `${path}?after=${afterSeq}` : path
}

export interface UnsavedAnswer {
  type: 'unsaved'
  id: number
  unsaved: boolean
}

export function unsavedAnswerOf(text: string): UnsavedAnswer | null {
  if (!text.startsWith('{"type":"unsaved"')) return null
  try {
    const value = JSON.parse(text) as Partial<UnsavedAnswer>
    return value.type === 'unsaved' && typeof value.id === 'number' && typeof value.unsaved === 'boolean'
      ? { type: 'unsaved', id: value.id, unsaved: value.unsaved }
      : null
  } catch {
    return null
  }
}
