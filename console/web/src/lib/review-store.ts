import type { ReviewEntry } from '@dfs/contracts'
import { reviewId } from '@dfs/ui/lib/review-entry'
import { addHandoff, type HandoffDraft } from './handoff'
import { projectSendGrant, refreshProjectList, type SendGrant } from './projects'
import { openReviewDatabase } from './review-db'
import { pendingFilesForDraft } from './uploads/pending-files'
import { threadSelection } from './uploads/thread-selection'
import type { ContextPart } from './view-context'

export type Note = ReviewEntry & { revision: number }
export type PendingUpload = { selectionId: string; grantGeneration: number; name: string; size: number }
export type ReviewList = {
  uploads: PendingUpload[]
  notes: Note[]
  limited: boolean
  cards: HandoffDraft[]
  parts: ContextPart[]
  sentContexts: Record<string, string>
}
type Change = (notes: Note[]) => Note[]
const prefix = 'dfs:review:'
export const emptyList = (): ReviewList => ({
  uploads: [],
  notes: [],
  cards: [],
  parts: [],
  sentContexts: {},
  limited: false,
})

export function reviewKey(host: string, project: string, thread: string | null) {
  return prefix + JSON.stringify([host, project, thread])
}

export function remaining(notes: Note[], sent: Note[]) {
  const versions = new Map(sent.map((note) => [note.key, note.revision]))
  return notes.filter((note) => versions.get(note.key) !== note.revision)
}

export function withoutImages(notes: Note[]) {
  return notes.map(({ image, ...note }) => note)
}

async function read(key: string): Promise<ReviewList> {
  return { ...emptyList(), ...(await stored(key)) }
}

async function stored<T = ReviewList>(key: string): Promise<T | undefined> {
  const backup = localStorage.getItem(key)
  if (backup) return JSON.parse(backup)
  const db = await openReviewDatabase().catch(() => null)
  if (!db) return undefined
  return new Promise((resolve, reject) => {
    const request = db.transaction('lists').objectStore('lists').get(key)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function put(key: string, data: ReviewList, receipt?: string) {
  const db = await openReviewDatabase()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('lists', 'readwrite')
    const store = tx.objectStore('lists')
    try {
      if (
        data.uploads.length ||
        data.notes.length ||
        data.cards.length ||
        data.parts.length ||
        Object.keys(data.sentContexts).length
      )
        store.put(data, key)
      else store.delete(key)
      if (receipt) store.add(true, receipt)
    } catch (error) {
      tx.abort()
      reject(error)
      return
    }
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
  })
  localStorage.removeItem(key)
}

async function persist(key: string, data: ReviewList, receipt?: string) {
  try {
    await put(key, data, receipt)
  } catch {
    data = {
      ...data,
      notes: withoutImages(data.notes),
      cards: data.cards.map((card) => ({ ...card, images: [] })),
      limited: true,
    }
    try {
      await put(key, data, receipt)
    } catch (error) {
      if (receipt) throw error
      localStorage.setItem(key, JSON.stringify(data))
    }
  }
  return data
}

const events = new EventTarget()
let channel: BroadcastChannel | undefined
export function watchReviews(reload: () => void, key?: string) {
  const listener = (event: Event) => {
    if (!key || !(event instanceof MessageEvent) || !event.data || event.data === key) reload()
  }
  channel ??= new BroadcastChannel(prefix)
  channel.addEventListener('message', listener)
  events.addEventListener('change', listener)
  return () => {
    channel?.removeEventListener('message', listener)
    events.removeEventListener('change', listener)
  }
}

function changed(key: string) {
  channel ??= new BroadcastChannel(prefix)
  channel.postMessage(key)
  events.dispatchEvent(new MessageEvent('change', { data: key }))
}

async function lease<T>(name: string, work: () => Promise<T>, unavailable?: () => T) {
  const db = await openReviewDatabase().catch(() => null)
  if (!db) return work()
  const owner = reviewId()
  const key = `lease:${name}`
  const update = (release: boolean) =>
    new Promise<boolean>((resolve, reject) => {
      const tx = db.transaction('lists', 'readwrite')
      const store = tx.objectStore('lists')
      const request = store.get(key)
      let acquired = false
      request.onsuccess = () => {
        const prior = request.result
        if (prior && prior.owner !== owner && prior.until > Date.now()) return
        if (release) store.delete(key)
        else store.put({ owner, until: Date.now() + 15000 }, key)
        acquired = true
      }
      tx.oncomplete = () => resolve(acquired)
      tx.onabort = () => reject(tx.error)
    })
  while (!(await update(false))) {
    if (unavailable) return unavailable()
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  const renew = setInterval(() => void update(false).catch(() => {}), 5000)
  try {
    return await work()
  } finally {
    clearInterval(renew)
    await update(true).catch(() => {})
  }
}

export interface TextVersion {
  text: string
  revision: string
}
const blank: TextVersion = { text: '', revision: '' }

export function reviewScope(
  project: string,
  thread: string | null,
  grant: SendGrant | null = projectSendGrant(project, thread),
) {
  const current = () => grant !== null && grant === projectSendGrant(project, thread)
  const belongs = (card: HandoffDraft) =>
    grant === 'local' || (grant !== null && card.grantGeneration === grant.generation)
  const retained = (card: HandoffDraft) => !card.upload || threadSelection.status(project, card.upload) !== 'removed'
  const uncertain = (card: HandoffDraft) => !!card.upload && threadSelection.status(project, card.upload) === 'unknown'
  const selected = (card: HandoffDraft) => !card.upload || threadSelection.status(project, card.upload) === 'selected'
  const prune = (before: ReviewList) => {
    if (!grant || !current()) return before
    const cards = before.cards.filter(
      (card) =>
        retained(card) &&
        (grant === 'local' ||
          (card.grantGeneration !== undefined &&
            Number.isSafeInteger(card.grantGeneration) &&
            card.grantGeneration >= grant.generation)),
    )
    const uploads = before.uploads.filter(
      (item) =>
        grant !== 'local' &&
        item.grantGeneration >= grant.generation &&
        threadSelection.selectionStatus(project, item.selectionId) !== 'removed',
    )
    return cards.length === before.cards.length && uploads.length === before.uploads.length
      ? before
      : { ...before, cards, uploads }
  }
  const route = reviewKey(location.origin, project, thread)
  const draftKey = reviewKey(location.origin, project, null)
  const resolve = () => localStorage.getItem(`${route}:list`) ?? route
  const lock = <T>(work: () => Promise<T>) =>
    navigator.locks ? navigator.locks.request(draftKey, work) : lease(draftKey, work)
  let key = route
  try {
    key = resolve()
  } catch {}
  let settled: string | null = null
  const active = () => (settled ? localStorage.getItem(`${settled}:list`) === key : resolve() === key)
  const openedKey = `${key}:opened`
  const textKey = `${key}:text`
  const readText = (): TextVersion => JSON.parse(localStorage.getItem(textKey) ?? 'null') ?? blank
  const saveText = (value: TextVersion, expected?: string) => {
    if (!active() || (expected !== undefined && readText().revision !== expected)) return
    const notify = !thread && !settled && Boolean(value.text.trim()) !== Boolean(readText().text.trim())
    if (value.text) localStorage.setItem(textKey, JSON.stringify(value))
    else localStorage.removeItem(textKey)
    if (notify) changed(key)
  }
  const update = (apply: (data: ReviewList) => ReviewList | null, receipt?: string, incoming?: HandoffDraft) =>
    lock(async () => {
      if (!active()) return emptyList()
      const alreadyAdded = receipt && (await stored<boolean>(receipt))
      const before = await read(key)
      if (incoming?.upload || before.uploads.length || before.cards.some((card) => card.upload))
        await threadSelection.sync()
      if (alreadyAdded) return before
      const next = apply(before)
      if (!next || (next === before && !receipt)) return before
      const selection = incoming?.upload?.selectionId
      const result = await persist(
        key,
        selection ? { ...next, uploads: next.uploads.filter((item) => item.selectionId !== selection) } : next,
        receipt,
      )
      for (const card of before.cards)
        if (
          card.upload?.selectionId &&
          !result.cards.some((entry) => entry.upload?.selectionId === card.upload?.selectionId)
        )
          threadSelection.release(project, card.upload.selectionId)
      changed(key)
      return result
    })
  return {
    key,
    openedAt: () => Number(localStorage.getItem(openedKey)) || 0,
    markOpened: () => localStorage.setItem(openedKey, String(Date.now())),
    generation: key.startsWith(draftKey) ? key.slice(draftKey.length) : null,
    active,
    readText,
    saveText,
    update,
    rememberUploads: (uploads: PendingUpload[]) =>
      update((before) => ({ ...before, uploads: [...before.uploads, ...uploads] })),
    load: async () => {
      const list = await update(prune)
      const cards = current() ? list.cards.filter((card) => belongs(card) && retained(card)) : []
      const uploads =
        current() && grant && grant !== 'local'
          ? list.uploads.filter(
              (item) =>
                item.grantGeneration === grant.generation &&
                threadSelection.selectionStatus(project, item.selectionId) === 'selected',
            )
          : []
      return { ...list, uploads, cards: cards.filter((card) => !uncertain(card)), uncertain: cards.some(uncertain) }
    },
    removeCard: (key: string) =>
      update((before) => ({ ...before, cards: before.cards.filter((card) => card.key !== key || !belongs(card)) })),
    change: (apply: Change) =>
      update((before) => {
        const notes = apply(before.notes)
        return notes === before.notes ? before : { ...before, notes }
      }),
    add: async (card: HandoffDraft, uploadId?: string) => {
      let accepted = true
      await update(
        (before) => {
          if (!grant || !current()) return null
          const list = prune(before)
          if (!selected(card) || (card.grantGeneration !== undefined && !belongs(card)) || !list.cards.every(belongs)) {
            accepted = false
            return null
          }
          if (uploadId && list.cards.some((c) => c.handoff === card.handoff || c.key === card.key)) return list
          const cards = addHandoff(
            list.cards,
            grant === 'local' ? card : { ...card, grantGeneration: grant.generation },
          )
          if (!cards) {
            accepted = false
            return null
          }
          return { ...before, cards }
        },
        uploadId ? `upload:${uploadId}` : undefined,
        card,
      )
      return accepted && active() && current() && selected(card)
    },
    delivered: (notes: Note[], cards: HandoffDraft[]) =>
      update((before) => ({
        ...before,
        notes: remaining(before.notes, notes),
        cards: before.cards.filter((card) => !belongs(card) || !cards.some((sent) => sent.key === card.key)),
      })),
    discard: async () => {
      if (!active()) return
      localStorage.removeItem(textKey)
      localStorage.removeItem(`${key}:owner`)
      localStorage.removeItem(openedKey)
      localStorage.setItem(`${route}:list`, route + reviewId())
      const pending = pendingFilesForDraft(key)
      for (const item of pending.snapshot()) {
        pending.remove('', item.batchId, item.key)
        threadSelection.release(project, item.selectionId ?? item.key)
      }
      changed(key)
      return lock(async () => {
        const { cards, uploads } = await read(key)
        await persist(key, emptyList())
        for (const item of uploads) threadSelection.release(project, item.selectionId)
        for (const card of cards)
          if (card.upload?.selectionId) threadSelection.release(project, card.upload.selectionId)
      })
    },
    settle: (id: string) =>
      lock(async () => {
        if (thread || settled || !active()) return
        const target = reviewKey(location.origin, project, id)
        localStorage.setItem(`${target}:list`, key)
        try {
          localStorage.setItem(`${route}:list`, draftKey + reviewId())
        } catch (error) {
          localStorage.removeItem(`${target}:list`)
          throw error
        }
        settled = target
        localStorage.removeItem(openedKey)
        localStorage.removeItem(`${key}:owner`)
        changed(key)
      }),
    send: (batch: Note[], cards: HandoffDraft[], work: () => Promise<boolean>, seen: PendingUpload[] = []) => {
      const name = `${key}:send`
      const verify = async () => {
        if (!active() || !current() || !cards.every(belongs)) return false
        if (grant !== 'local' && cards.length) await refreshProjectList()
        const saved = await read(key)
        if (
          threadSelection.unsaved(project) ||
          saved.uploads.length ||
          cards.some((card) => card.upload) ||
          saved.cards.some((card) => card.upload)
        )
          await threadSelection.sync()
        if (
          !cards.every(selected) ||
          (grant !== 'local' &&
            saved.uploads.some(
              (item) =>
                item.grantGeneration === grant?.generation &&
                !seen.some((known) => known.selectionId === item.selectionId) &&
                threadSelection.selectionStatus(project, item.selectionId) === 'selected',
            )) ||
          saved.cards.some(
            (card) => card.upload && belongs(card) && selected(card) && !cards.some((c) => c.key === card.key),
          ) ||
          batch.some((sent) => !saved.notes.some((note) => note.key === sent.key && note.revision === sent.revision)) ||
          cards.some((sent) => !saved.cards.some((c) => belongs(c) && selected(c) && c.key === sent.key))
        )
          return false
        return active() && current() && work()
      }
      return navigator.locks
        ? navigator.locks.request(name, { ifAvailable: true }, (lock) => (lock ? verify() : false))
        : lease(name, verify, () => false)
    },
  }
}

export type ReviewScope = ReturnType<typeof reviewScope>
