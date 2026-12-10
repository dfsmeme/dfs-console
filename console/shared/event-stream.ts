export const CONSOLE_EVENTS_PATH = '/api/events'
export const THREAD_GONE_CLOSE_CODE = 4404

export function threadEventsPath(threadId: string, afterSeq = 0) {
  const path = `/api/threads/${encodeURIComponent(threadId)}/events`
  return afterSeq > 0 ? `${path}?after=${afterSeq}` : path
}
