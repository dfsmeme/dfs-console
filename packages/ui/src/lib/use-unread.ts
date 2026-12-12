import { useCallback, useMemo, useRef, useState } from 'react'

export interface UnreadEntry<V> {
  id: string
  unread: V | null
}

export function useUnread<V>(
  entries: readonly UnreadEntry<V>[],
  seen: (ids: readonly string[] | null) => Promise<unknown>,
) {
  const [readNow, setReadNow] = useState<ReadonlySet<string>>(new Set())
  const views = useMemo(
    () => new Map(entries.flatMap((entry) => (entry.unread ? [[entry.id, entry.unread] as const] : []))),
    [entries],
  )
  const unread = useMemo(() => new Set([...views.keys()].filter((id) => !readNow.has(id))), [views, readNow])
  const unreadRef = useRef(unread)
  unreadRef.current = unread
  const viewsRef = useRef(views)
  viewsRef.current = views
  const seenRef = useRef(seen)
  seenRef.current = seen
  const [justRead, setJustRead] = useState<ReadonlyMap<string, V>>(new Map())
  const sinceSeen = (id: string) => views.get(id) ?? justRead.get(id) ?? null

  const markRead = useCallback((ids: readonly string[] | null) => {
    const fresh = ids ?? [...unreadRef.current]
    const read = fresh.flatMap((id) => {
      const view = unreadRef.current.has(id) ? viewsRef.current.get(id) : undefined
      return view ? [[id, view] as const] : []
    })
    if (!read.length) return
    setJustRead((now) => new Map([...now, ...read]))
    unreadRef.current = new Set([...unreadRef.current].filter((id) => !fresh.includes(id)))
    setReadNow((now) => new Set([...now, ...fresh]))
    void seenRef.current(ids).finally(() => setReadNow((now) => new Set([...now].filter((id) => !fresh.includes(id)))))
  }, [])

  return { unread, sinceSeen, markRead }
}
