import { reviewId } from '@dfs/ui/lib/review-entry'
import { openReviewDatabase } from '../review-db'

const LOCAL = 'df521701'
const DATABASE = 'df521702'
const LIMIT = 4096
export const CHOICES_KEY = 'dfs-upload-choices'
export const ACTIVE_PREFIX = `${CHOICES_KEY}:`
export const LEGACY_KEY = 'dfs-upload-removed'
const REMOVING = `${CHOICES_KEY}:removing:`

export function removalWorker() {
  if (
    typeof window === 'undefined' ||
    typeof navigator.locks?.query === 'function' ||
    typeof SharedWorker === 'undefined'
  )
    return
  try {
    let worker: SharedWorker | undefined = new SharedWorker(new URL('./removal-worker.ts', import.meta.url), {
      type: 'module',
      name: REMOVING,
    })
    const channel = new BroadcastChannel(REMOVING)
    const readers = new Map<string, (keys: string[]) => void>()
    type Message = { key: string; pending: boolean } | { request: string }
    let queue: Message[] | undefined = []
    const close = () => {
      worker?.port.close()
      worker = undefined
      queue = undefined
      channel.close()
      for (const resolve of readers.values()) resolve([])
      readers.clear()
    }
    worker.onerror = close
    worker.port.addEventListener('close', close)
    worker.port.start()
    channel.onmessageerror = close
    channel.onmessage = ({ data }) => {
      if (data === 'ready' && queue) {
        for (const message of queue) channel.postMessage(message)
        queue = undefined
      } else if (data?.response) {
        readers.get(data.response)?.(data.keys)
        readers.delete(data.response)
      }
    }
    channel.postMessage('connect')
    const send = (message: Message) => {
      if (queue) queue.push(message)
      else if (worker) channel.postMessage(message)
    }
    return {
      set(key: string, pending: boolean) {
        send({ key, pending })
      },
      read() {
        return new Promise<string[]>((resolve) => {
          if (!worker) return resolve([])
          const request = reviewId()
          readers.set(request, resolve)
          send({ request })
        })
      },
    }
  } catch {}
}

export function holdRemoval(key: string) {
  if (typeof window === 'undefined' || !navigator.locks?.query) return
  let release: (() => void) | undefined
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  void navigator.locks.request(REMOVING + key, { mode: 'shared' }, () => pending).catch(() => {})
  return release
}

export async function pendingRemovals() {
  if (typeof window === 'undefined' || !navigator.locks?.query) return []
  const snapshot = await navigator.locks.query().catch(() => null)
  return (snapshot?.held ?? []).flatMap(({ name }) => (name?.startsWith(REMOVING) ? [name.slice(REMOVING.length)] : []))
}

export function selectionKey(project: string | null, batchId: string | null, id: string) {
  return JSON.stringify([project, batchId, id])
}

export function choiceStorage(id?: string) {
  if (id?.length !== 32) return null
  if (id.startsWith(LOCAL)) return 'local'
  if (id.startsWith(DATABASE)) return 'database'
  return null
}

export function newChoiceId(project: string | null) {
  const random = reviewId().slice(LOCAL.length)
  const id = LOCAL + random
  try {
    const local = localStorage
    if (local.length >= LIMIT && Object.keys(local).filter((key) => key.startsWith(ACTIVE_PREFIX)).length >= LIMIT)
      return DATABASE + random
    const key = ACTIVE_PREFIX + selectionKey(project, null, id)
    local.setItem(key, '1')
    return local.getItem(key) === '1' ? id : DATABASE + random
  } catch {
    return DATABASE + random
  }
}

type Choices = {
  active: string[]
  revoked: string[]
  removed: string[]
  legacyIncomplete: boolean
}

function entries(value: unknown): string[] {
  if (!Array.isArray(value) || value.some((id) => typeof id !== 'string')) throw new Error()
  return value
}

function choices(value?: Choices): Choices {
  if (value === undefined) return { active: [], removed: [], revoked: [], legacyIncomplete: false }
  if (typeof value.legacyIncomplete !== 'boolean') throw new Error()
  return {
    active: entries(value.active),
    removed: entries(value.removed),
    revoked: entries(value.revoked),
    legacyIncomplete: value.legacyIncomplete,
  }
}

function readLocal() {
  const value = localStorage.getItem(CHOICES_KEY)
  return choices(value == null ? undefined : JSON.parse(value))
}

type Change = (current: Choices) => Choices

export async function reserveChoices(project: string | null, ids: string[]) {
  const keys = ids.filter((id) => choiceStorage(id) === 'database').map((id) => selectionKey(project, null, id))
  if (!keys.length) return
  await storedChoices((current) => {
    if (current.active.length + keys.length > LIMIT) throw new Error()
    return { ...current, active: [...current.active, ...keys] }
  })
}

export async function forgetChoice(key: string, storage: ReturnType<typeof choiceStorage>) {
  if (storage === 'local') {
    try {
      localStorage.removeItem(ACTIVE_PREFIX + key)
      if (localStorage.getItem(ACTIVE_PREFIX + key) == null) return
    } catch {}
  }
  const remember: Change = (current) => {
    if (storage) {
      const revoked = [...new Set([...current.revoked, key])]
      if (revoked.length > LIMIT) throw new Error()
      return { ...current, revoked }
    }
    const removed = [...new Set([...current.removed, key])]
    return {
      ...current,
      removed: removed.slice(-LIMIT),
      legacyIncomplete: current.legacyIncomplete || removed.length > LIMIT,
    }
  }
  try {
    await storedChoices(
      storage === 'database'
        ? (current) => ({ ...current, active: current.active.filter((id) => id !== key) })
        : remember,
    )
  } catch {
    const save = () => localStorage.setItem(CHOICES_KEY, JSON.stringify(remember(readLocal())))
    if (navigator.locks) await navigator.locks.request(CHOICES_KEY, save)
    else save()
  }
}

export async function loadChoices() {
  const stored = await storedChoices().catch(() => null)
  const active = new Set(stored?.active)
  const removed = new Set([...(stored?.removed ?? []), ...(stored?.revoked ?? [])])
  let legacyIncomplete = stored?.legacyIncomplete ?? false
  let readable = !!stored
  try {
    const local = readLocal()
    for (const key of [...local.removed, ...local.revoked]) removed.add(key)
    legacyIncomplete ||= local.legacyIncomplete
  } catch {
    readable = false
  }
  try {
    for (const key of entries(JSON.parse(localStorage.getItem(LEGACY_KEY) ?? '[]'))) removed.add(key)
  } catch {
    legacyIncomplete = true
  }
  return { active, removed, legacyIncomplete, readable, database: !!stored }
}

async function storedChoices(change?: Change) {
  const db = await openReviewDatabase()
  return new Promise<Choices>((resolve, reject) => {
    const tx = db.transaction('lists', change ? 'readwrite' : 'readonly')
    const store = tx.objectStore('lists')
    const request = store.get(CHOICES_KEY)
    let result: Choices
    request.onsuccess = () => {
      try {
        const current = choices(request.result)
        result = change ? change(current) : current
        if (change) store.put(result, CHOICES_KEY)
      } catch {
        tx.abort()
      }
    }
    tx.oncomplete = () => resolve(result)
    tx.onabort = () => reject(tx.error)
  })
}
