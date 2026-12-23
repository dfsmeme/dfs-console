import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { bothOf, copyOf, UPLOAD_OFFSET_HEADER } from '@dfs/contracts'
import { CLIENT_USER_AGENT_MARK, SESSION_COOKIE } from '@dfs/contracts/desktop'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { pairingCopy } from '../copy/client/pairing.ts'
import { shellCopy } from '../copy/client/shell.ts'
import { NotifyPermission } from '../notify-permission.ts'
import { ConnectionStore } from './connections.ts'
import { ClientShell } from './shell.ts'
import { identityOf } from './uploads/files.ts'
import { QueueStore } from './uploads/store.ts'

const { windows, register, unlock, resume, loadURL } = vi.hoisted(() => ({
  windows: vi.fn(
    class {
      setVisible = vi.fn()
      webContents = {
        setWindowOpenHandler: vi.fn(),
        on: vi.fn(),
        loadURL,
        ipc: { handle: vi.fn() },
        isDestroyed: () => true,
      }
    },
  ),
  loadURL: vi.fn(async () => {}),
  register: vi.fn(),
  unlock: vi.fn(),
  resume: vi.fn(),
}))

vi.mock('electron', () => ({
  app: { getPath: () => dir },
  session: {
    defaultSession: { getUserAgent: () => 'desktop' },
    fromPartition: () => ({
      getUserAgent: () => 'desktop',
      setUserAgent: vi.fn(),
      webRequest: { onBeforeRequest: vi.fn(), onBeforeSendHeaders: vi.fn(), onHeadersReceived: vi.fn() },
      setPermissionRequestHandler: vi.fn(),
      setPermissionCheckHandler: vi.fn(),
      clearStorageData: async () => {},
      clearCache: async () => {},
    }),
  },
  safeStorage: { isAsyncEncryptionAvailable: unlock },
  ipcMain: { handle: register },
  powerMonitor: { on: resume },
  powerSaveBlocker: { start: () => 1, stop: vi.fn() },
  BaseWindow: windows,
  WebContentsView: windows,
  Menu: { buildFromTemplate: vi.fn() },
}))

let dir: string
const notifyPermission = (userDataDir: string) =>
  new NotifyPermission({ appId: 'test', userDataDir, request: vi.fn(), openUrl: vi.fn(), log: vi.fn() })
let client: ClientShell | undefined

afterEach(() => {
  client?.quit()
  client = undefined
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  rmSync(dir, { recursive: true, force: true })
})

async function fixture() {
  dir = mkdtempSync(join(tmpdir(), 'dfs-client-'))
  const file = join(dir, 'connections.json')
  const encrypt = vi.fn(async (token: string) => Buffer.from(token))
  const decrypt = vi.fn(async (token: Buffer) => ({ result: token.toString(), shouldReEncrypt: false }))
  const store = new ConnectionStore(file, { encrypt, decrypt })
  const queue = new QueueStore(join(dir, 'uploads'))
  const peer = await store.add({ origin: 'https://peer.invalid', name: 'Peer', deviceId: 'a', session: 'first' })
  const other = await store.add({ origin: 'https://other.invalid', name: 'Other', deviceId: 'b', session: 'last' })
  store.opened(other.id)
  const path = join(dir, 'pending.wav')
  writeFileSync(path, 'sample')
  queue.save(peer.id, [
    {
      itemId: 'item',
      batchId: 'batch',
      name: 'pending.wav',
      size: 6,
      folderPath: null,
      path,
      identity: await identityOf(path),
      sample: null,
      spool: null,
      sha256: null,
      state: 'queued',
      error: null,
      fixes: [],
      priority: 1,
      addedAt: Date.now(),
    },
  ])
  const log = vi.fn()
  const start = () =>
    new ClientShell({
      appName: 'Test',
      version: '1',
      appPath: dir,
      shellDir: dir,
      userDataDir: dir,
      store,
      secureOrigins: [],
      notifyPermission: notifyPermission(dir),
      log,
      relaunch: vi.fn(),
      uploadsChanged: vi.fn(),
    })
  function delayRead(fail: boolean) {
    let finish!: () => void
    const wait = new Promise<void>((resolve) => {
      finish = resolve
    })
    decrypt.mockImplementationOnce(async (token) => {
      await wait
      if (fail) throw new Error('locked')
      return { result: token.toString(), shouldReEncrypt: false }
    })
    return finish
  }
  return { start, store, peer, other, queue, path, file, encrypt, decrypt, log, delayRead }
}

describe('打开已保存的工作台', () => {
  it.each(['解密', '重新加密', '写回密文'])(
    '本机%s失败时保留原登录和队列，重试后只续传截图剩下的部分',
    async (failure) => {
      const { start, store, peer, other, queue, path, file, encrypt, decrypt, log } = await fixture()
      const [entry] = queue.load(peer.id)
      const paused = { ...entry, state: 'paused' as const }
      const spool = queue.spoolPath('screen')
      mkdirSync(queue.spoolDir)
      writeFileSync(spool, 'screen')
      queue.save(peer.id, [
        paused,
        {
          ...entry,
          itemId: 'image',
          name: 'screen.png',
          path: null,
          spool: 'screen',
          identity: await identityOf(spool),
        },
      ])
      const saved = () => JSON.parse(readFileSync(file, 'utf8')).connections[0].session
      const original = saved()
      const unavailable = new Error('private storage detail')
      if (failure === '解密') decrypt.mockRejectedValue(unavailable)
      else {
        decrypt.mockResolvedValue({ result: 'first', shouldReEncrypt: true })
        if (failure === '重新加密') encrypt.mockRejectedValue(unavailable)
        else {
          encrypt.mockResolvedValue(Buffer.from('replacement'))
          mkdirSync(`${file}.tmp`)
        }
      }
      const requests: string[] = []
      const chunks: { offset: string | null; text: string }[] = []
      const fetch = vi.fn(async (url: string, init: RequestInit) => {
        requests.push(`${init.method ?? 'GET'} ${url}`)
        if (url.endsWith('/api/session')) return Response.json({})
        const session = { id: 'image', batchId: 'batch', size: 6 }
        if (url.endsWith('/precheck')) return Response.json({ session: { ...session, state: 'uploading', offset: 2 } })
        chunks.push({
          offset: new Headers(init.headers).get(UPLOAD_OFFSET_HEADER),
          text: await new Response(init.body).text(),
        })
        return Response.json({ ok: true, session: { ...session, state: 'done', offset: 6 } })
      })
      vi.stubGlobal('fetch', fetch)
      client = start()
      await vi.waitFor(() => expect(queue.load(peer.id)[1]?.sha256).toBeTruthy())
      const before = queue.load(peer.id)
      await client.open(peer.id)
      expect(queue.load(peer.id)).toEqual(before)
      expect(client.pending).toBe(1)
      expect(readFileSync(spool, 'utf8')).toBe('screen')
      expect(readFileSync(path, 'utf8')).toBe('sample')
      expect(saved()).toBe(original)
      expect(store.lastOpenedId).toBe(other.id)
      expect(store.get(peer.id)).toEqual({ ...peer, lastError: bothOf(pairingCopy, 'unreadable') })
      expect(store.get(other.id)).toEqual(other)
      expect(requests).toEqual([])
      expect(windows).not.toHaveBeenCalled()
      expect(log.mock.calls.flat().join(' ')).not.toContain(unavailable.message)
      expect(log).not.toHaveBeenCalledWith(copyOf(shellCopy).sessionExpired(peer.origin))

      if (failure === '写回密文') rmSync(`${file}.tmp`, { recursive: true })
      decrypt.mockReset()
      encrypt.mockReset()
      await client.retry()
      expect(loadURL).toHaveBeenCalledExactlyOnceWith(`${peer.origin}/`)
      expect(store.get(peer.id)?.lastError).toBeNull()
      await vi.waitFor(() => expect(client?.pending).toBe(0))
      const image = `${peer.origin}/plugins/assets/api/uploads/image`
      expect(requests).toEqual([`GET ${peer.origin}/api/session`, `POST ${image}/precheck`, `PATCH ${image}`])
      expect(chunks).toEqual([{ offset: '2', text: 'reen' }])
      for (const [, init] of fetch.mock.calls)
        expect(new Headers(init.headers).get('cookie')).toBe(`${SESSION_COOKIE}=first`)
      expect(queue.load(peer.id)).toEqual([paused])
      expect(existsSync(spool)).toBe(false)
    },
  )

  it.each(['切换到同名连接', '重新打开'])('%s后忽略上一次打开时迟到的读取失败', async (action) => {
    const { start, store, peer, other, queue, delayRead } = await fixture()
    store.rename(other.id, peer.name)
    const [entry] = queue.load(peer.id)
    queue.save(peer.id, [{ ...entry, state: 'paused' }])
    const finish = delayRead(true)
    const fetch = vi.fn(async () => Response.json({}))
    vi.stubGlobal('fetch', fetch)
    client = start()
    const opening = client.open(peer.id)
    const next = action === '重新打开' ? peer : other
    await client.open(next.id)
    finish()
    await opening
    expect(fetch).toHaveBeenCalledOnce()
    expect(loadURL).toHaveBeenCalledExactlyOnceWith(`${next.origin}/`)
    expect(store.get(peer.id)?.lastError).toBeNull()
    expect(queue.load(peer.id)).toHaveLength(1)
  })

  it.each(['删除中', '删除后'])('%s忽略打开时迟到的登录，不再探测会话', async (when) => {
    const { start, store, peer, other, queue, delayRead } = await fixture()
    const [entry] = queue.load(peer.id)
    queue.save(peer.id, [{ ...entry, state: 'paused' }])
    const finish = delayRead(false)
    const finishRemoval = delayRead(true)
    const fetch = vi.fn(async () => Response.json({}))
    vi.stubGlobal('fetch', fetch)
    client = start()
    const opening = client.open(peer.id)
    const removal = client.remove(peer.id)
    if (when === '删除后') {
      finishRemoval()
      await removal
    }
    finish()
    await opening
    if (when === '删除中') finishRemoval()
    expect(await removal).toEqual({ ok: true })
    expect(fetch).not.toHaveBeenCalled()
    expect(windows).not.toHaveBeenCalled()
    expect(store.get(peer.id)).toBeNull()
    expect(queue.load(peer.id)).toEqual([])
    expect(store.get(other.id)).toEqual(other)
  })
})

describe('已配对工作台的后台续传', () => {
  it('没有积压时不访问旧工作台，也不打开连接列表或探测钥匙串', async () => {
    const { start, peer, queue } = await fixture()
    queue.forget(peer.id)
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    client = start()
    expect(client.pending).toBe(0)
    expect(fetch).not.toHaveBeenCalled()
    expect(unlock).not.toHaveBeenCalled()
    expect(windows).not.toHaveBeenCalled()
  })

  it('没有打开连接窗口时，沿用队列所属连接的登录，只送一次', async () => {
    const { start, store, peer, other, queue } = await fixture()
    const fetch = vi.fn(async (_url: string, _init: RequestInit) =>
      Response.json({ session: { id: 'item', batchId: 'batch', state: 'done', size: 6, offset: 6 } }),
    )
    vi.stubGlobal('fetch', fetch)
    client = start()
    expect(client.pending).toBe(1)
    await vi.waitFor(() => expect(client?.pending).toBe(0))
    expect(queue.load(peer.id)).toEqual([])
    expect(store.lastOpenedId).toBe(other.id)
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe(`${peer.origin}/plugins/assets/api/uploads/item/precheck`)
    expect(init.redirect).toBe('manual')
    expect(new Headers(init.headers).get('cookie')).toBe(`${SESSION_COOKIE}=first`)
    expect(new Headers(init.headers).get('user-agent')).toContain(CLIENT_USER_AGENT_MARK)
    expect(resume).toHaveBeenCalledTimes(1)
    expect(new Set(register.mock.calls.map(([name]) => name)).size).toBe(register.mock.calls.length)
    expect(windows).not.toHaveBeenCalled()
    expect(unlock).not.toHaveBeenCalled()
  })

  it('确认撤销后只清理对应的队列，保留源文件和其他连接', async () => {
    const { start, store, peer, other, queue, path } = await fixture()
    const fetch = vi.fn(async (url: string) => new Response(null, { status: url.startsWith(peer.origin) ? 401 : 500 }))
    vi.stubGlobal('fetch', fetch)
    client = start()
    await vi.waitFor(() => expect(store.get(peer.id)?.lastError).toBeTruthy())
    expect(queue.load(peer.id)).toEqual([])
    expect(client.pending).toBe(0)
    expect(existsSync(path)).toBe(true)
    expect(store.get(other.id)).toEqual(other)
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      `${peer.origin}/plugins/assets/api/uploads/item/precheck`,
      `${peer.origin}/api/session`,
    ])
    expect(windows).not.toHaveBeenCalled()
  })
})
