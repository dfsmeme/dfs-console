import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { openReviewDatabase } from '../review-db'
import { ACTIVE_PREFIX, CHOICES_KEY, LEGACY_KEY, newChoiceId, removalWorker, selectionKey } from './choice-store'
import { ThreadSelection } from './thread-selection'

const store = new Map<string, string>()
const file = { batchId: 'batch', id: 'item' }

beforeEach(() => {
  store.clear()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key),
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function full() {
  vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
    throw new DOMException('Quota', 'QuotaExceededError')
  })
}

it('选完后写满，按原选择撤销，不扩大到同批旁件、同名项目或重选', async () => {
  const first = new ThreadSelection()
  const removed = newChoiceId('p')
  const kept = newChoiceId('p')
  await first.reserve('p', [removed, kept])
  full()
  first.remove('p', file.batchId, file.id, removed)
  await first.sync()
  const again = newChoiceId('p')
  expect(await first.reserve('p', [again])).toBe(true)
  const other = new ThreadSelection()
  await other.sync()
  expect(other.status('p', { ...file, selectionId: removed })).toBe('removed')
  expect(other.status('p', { ...file, id: 'other', selectionId: kept })).toBe('selected')
  expect(other.status('p', { ...file, batchId: 'new', selectionId: again })).toBe('selected')
  expect(other.status('other', file)).toBe('selected')
  expect(store.has('dfs-upload-delivered')).toBe(false)
})

it('选择前已写满，两个页面一起移除，回执前和旧批次都在刷新后生效', async () => {
  full()
  const a = new ThreadSelection()
  const b = new ThreadSelection()
  const selectionId = newChoiceId('p')
  expect(await a.reserve('p', [selectionId])).toBe(true)
  await b.sync()
  expect(b.status('p', { ...file, selectionId })).toBe('selected')
  a.remove('p', null, selectionId)
  b.remove('q', file.batchId, file.id)
  await Promise.all([a.sync(), b.sync()])
  const reload = new ThreadSelection()
  await reload.sync()
  expect(reload.status('p', { ...file, selectionId })).toBe('removed')
  expect(reload.status('p', file)).toBe('selected')
  expect(reload.status('q', file)).toBe('removed')
  expect(reload.status('q', { ...file, batchId: 'fresh' })).toBe('selected')
  expect(store.size).toBe(0)
})

it('五百次之后仍尊重最早的移除和旧记录，不逐件留下新历史', async () => {
  const legacy = JSON.stringify([selectionKey('old', file.batchId, file.id)])
  store.set(LEGACY_KEY, legacy)
  const page = new ThreadSelection()
  const first = newChoiceId('scope')
  page.remove('scope', null, first)
  for (let i = 0; i < 500; i++) page.remove('scope', null, newChoiceId('scope'))
  await page.sync()
  const fresh = new ThreadSelection()
  await fresh.sync()
  expect(fresh.status('scope', { ...file, selectionId: first })).toBe('removed')
  expect(fresh.status('old', file)).toBe('removed')
  expect([...store]).toEqual([[LEGACY_KEY, legacy]])
})

it('读取失败不把未知当选中，旧记录溢出或损坏时仍能明确重选', async () => {
  const page = new ThreadSelection()
  store.set(LEGACY_KEY, '{')
  const selectionId = newChoiceId('test')
  await page.sync()
  expect(page.status('test', file)).toBe('unknown')
  expect(page.status('test', { ...file, selectionId })).toBe('selected')
  const db = await openReviewDatabase()
  const transaction = vi.spyOn(db, 'transaction').mockImplementation(() => {
    throw new Error()
  })
  await page.sync()
  expect(page.status('test', { ...file, selectionId })).toBe('unknown')
  transaction.mockRestore()
  store.delete(LEGACY_KEY)
  store.set(CHOICES_KEY, JSON.stringify({ active: [], removed: [], revoked: [], legacyIncomplete: true }))
  await page.sync()
  expect(page.status('test', file)).toBe('unknown')
  expect(page.status('test', { ...file, selectionId })).toBe('selected')
  page.release('test', selectionId)
  await page.sync()
  expect([...store.keys()].some((key) => key.startsWith(ACTIVE_PREFIX))).toBe(false)
})

function blockRemoval() {
  vi.stubGlobal('navigator', { locks: { request: async (_: string, work: () => void) => work() } })
  const denied = () => {
    throw new DOMException('Unavailable', 'SecurityError')
  }
  const local = vi.spyOn(localStorage, 'removeItem').mockImplementation(denied)
  const backup = vi.spyOn(localStorage, 'setItem').mockImplementation(denied)
  const database = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(denied)
  return { local, backup, database }
}

it.each(['local', 'database'])('%s 登记后两处撤销都失败，重读旧值仍拦住原件，恢复后只补存一次', async (storage) => {
  const page = new ThreadSelection()
  if (storage === 'database') full()
  const selectionId = newChoiceId('p')
  const kept = newChoiceId('p')
  vi.restoreAllMocks()
  expect(selectionId.startsWith(storage === 'local' ? 'df521701' : 'df521702')).toBe(true)
  expect(await page.reserve('p', [selectionId, kept])).toBe(true)
  const stale = page.snapshot()
  const { local, database } = blockRemoval()
  page.remove('p', file.batchId, file.id, selectionId)
  await Promise.all([page.sync(), page.sync()])
  expect(page.unsaved('p')).toBe(true)
  expect(page.unsaved('q')).toBe(false)
  expect(stale('p', [], file.batchId, file.id, selectionId)).toBe(false)
  expect(page.status('p', { ...file, id: 'other', selectionId: kept })).toBe('selected')
  expect(database).toHaveBeenCalledTimes(1)
  const other = new ThreadSelection()
  await other.sync()
  expect(other.status('p', { ...file, selectionId })).toBe('selected')
  local.mockRestore()
  database.mockRestore()
  const writes = storage === 'local' ? vi.spyOn(localStorage, 'removeItem') : vi.spyOn(IDBObjectStore.prototype, 'put')
  await Promise.all([page.sync(), page.sync()])
  expect(page.unsaved('p')).toBe(false)
  await page.sync()
  expect(writes).toHaveBeenCalledTimes(1)
  await other.sync()
  expect(other.status('p', { ...file, selectionId })).toBe('removed')
  expect(other.status('p', { ...file, id: 'other', selectionId: kept })).toBe('selected')
})

it('同源页接手待撤销的选择，只有备用恢复时，原标记仍在也可解除提醒', async () => {
  const windows = new EventTarget()
  vi.stubGlobal('window', windows)
  const channels: BroadcastChannel[] = []
  vi.stubGlobal(
    'BroadcastChannel',
    class extends BroadcastChannel {
      constructor(name: string) {
        super(name)
        channels.push(this)
      }
    },
  )
  try {
    const a = new ThreadSelection()
    const selectionId = newChoiceId('p')
    await a.reserve('p', [selectionId])
    const { database } = blockRemoval()
    a.remove('p', null, selectionId)
    await a.sync()
    expect(a.unsaved('p')).toBe(true)
    const b = new ThreadSelection()
    await vi.waitFor(() => expect(b.unsaved('p')).toBe(true))
    await b.sync()
    expect(b.status('p', { ...file, selectionId })).toBe('removed')
    database.mockRestore()
    await b.sync()
    await vi.waitFor(() => expect(a.unsaved('p')).toBe(false))
    expect(b.unsaved('p')).toBe(false)
    expect(store.get(ACTIVE_PREFIX + selectionKey('p', null, selectionId))).toBe('1')
    const other = new ThreadSelection()
    await other.sync()
    expect(other.status('p', { ...file, selectionId })).toBe('removed')
    expect(other.unsaved('p')).toBe(false)
  } finally {
    for (const channel of channels) channel.close()
  }
})

it('旧批次按项目和条目补存，写后未查到记录时仍拦住交付', async () => {
  const page = new ThreadSelection()
  const { backup, database } = blockRemoval()
  backup.mockImplementation(() => {})
  page.remove('old-project', file.batchId, file.id)
  await page.sync()
  expect(page.unsaved('old-project')).toBe(true)
  expect(page.status('old-project', file)).toBe('removed')
  expect(page.status('other', file)).toBe('selected')
  database.mockRestore()
  expect(page.remove('old-project', file.batchId, file.id)).toBe(false)
  await page.sync()
  expect(page.unsaved('old-project')).toBe(false)
  const other = new ThreadSelection()
  await other.sync()
  expect(other.status('old-project', file)).toBe('removed')
  expect(other.status('old-project', { ...file, batchId: 'new' })).toBe('selected')
})

it('原页忙时新页面从共享锁接手，读回撤销后释放自己的锁，迟到信号不重复写', async () => {
  const selectionId = newChoiceId('p')
  const key = selectionKey('p', null, selectionId)
  const name = `${CHOICES_KEY}:removing:${key}`
  const held = [{ name }]
  const request = vi.fn(async (name: string, options: LockOptions, keep: () => Promise<void>) => {
    expect(options.mode).toBe('shared')
    held.push({ name })
    await keep()
    held.pop()
  })
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('navigator', { locks: { request, query: async () => ({ held }) } })
  vi.stubGlobal(
    'BroadcastChannel',
    class {
      postMessage() {}
    },
  )
  const remove = vi.spyOn(localStorage, 'removeItem')
  const page = new ThreadSelection()
  await page.sync()
  expect(request).toHaveBeenCalledOnce()
  expect(page.unsaved('p')).toBe(false)
  expect(page.status('p', { ...file, selectionId })).toBe('removed')
  expect(held).toEqual([{ name }])
  await page.sync()
  expect(remove).toHaveBeenCalledOnce()
})

it('无锁且原页未答复，新页向已启动的共享线程查到原件，补存后清退，保留旁件和新选择', async () => {
  vi.stubGlobal('navigator', {})
  const channels: BroadcastChannel[] = []
  const scope = Object.assign(new EventTarget(), { name: `${CHOICES_KEY}:removing:` })
  vi.stubGlobal('self', scope)
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal(
    'BroadcastChannel',
    class extends BroadcastChannel {
      constructor(name: string) {
        super(name)
        channels.push(this)
      }
      postMessage(value: unknown) {
        if (this.name !== CHOICES_KEY) super.postMessage(value)
      }
    },
  )
  vi.stubGlobal(
    'SharedWorker',
    class {
      port = Object.assign(new EventTarget(), { start() {}, close() {} })
    },
  )
  try {
    const first = new ThreadSelection()
    const removed = newChoiceId('p')
    const kept = newChoiceId('p')
    const reserved = first.reserve('p', [removed, kept])
    await import('./removal-worker')
    scope.dispatchEvent(new Event('connect'))
    expect(await reserved).toBe(true)
    const { local, database } = blockRemoval()
    first.remove('p', file.batchId, file.id, removed)
    await first.sync()
    expect(first.unsaved('p')).toBe(true)
    const peer = new ThreadSelection()
    await peer.sync()
    expect(peer.unsaved('p')).toBe(true)
    expect(peer.status('p', { ...file, selectionId: removed })).toBe('removed')
    expect(peer.status('p', { ...file, id: 'other', selectionId: kept })).toBe('selected')
    expect(peer.unsaved('other')).toBe(false)
    local.mockRestore()
    database.mockRestore()
    await peer.sync()
    await first.sync()
    expect(peer.unsaved('p')).toBe(false)
    expect(first.unsaved('p')).toBe(false)
    const probe = new BroadcastChannel(scope.name)
    const snapshot = new Promise((resolve) => {
      probe.onmessage = ({ data }) => {
        if (data.response === 'check') resolve(data.keys)
      }
    })
    probe.postMessage({ request: 'check' })
    expect(await snapshot).toEqual([])
    vi.restoreAllMocks()
    const again = newChoiceId('p')
    expect(await peer.reserve('p', [again])).toBe(true)
    expect(peer.status('p', { ...file, selectionId: again })).toBe('selected')
  } finally {
    for (const channel of channels) channel.close()
  }
})

it('无锁且共享线程载入失败，放行已排队和后续的选择核对', async () => {
  vi.stubGlobal('navigator', {})
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal(
    'BroadcastChannel',
    class {
      postMessage() {}
      close() {}
    },
  )
  let fail!: () => void
  vi.stubGlobal(
    'SharedWorker',
    class {
      port = Object.assign(new EventTarget(), { start() {}, close() {} })
      onerror?: () => void
      constructor() {
        fail = () => this.onerror?.()
      }
    },
  )
  const worker = removalWorker()
  const pending = worker?.read()
  fail()
  expect(await pending).toEqual([])
  expect(await worker?.read()).toEqual([])
})
