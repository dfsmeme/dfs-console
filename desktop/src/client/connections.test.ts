import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { type Cipher, ConnectionStore } from './connections.ts'

const cipher: Cipher = {
  encrypt: async (text) => Buffer.from(`enc:${Buffer.from(text).toString('hex')}`),
  decrypt: async (data) => {
    const text = data.toString()
    if (!text.startsWith('enc:')) throw new Error('bad')
    return { result: Buffer.from(text.slice(4), 'hex').toString(), shouldReEncrypt: false }
  },
}

const dirs: string[] = []
function storeFile() {
  const dir = mkdtempSync(join(tmpdir(), 'dfs-conn-'))
  dirs.push(dir)
  return join(dir, 'desktop', 'connections.json')
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('连接列表', () => {
  it('加一台：会话加密后才写进文件，文件只有自己能读；列表里不带会话', async () => {
    let now = 1000
    const file = storeFile()
    const store = new ConnectionStore(file, cipher, () => now)
    const added = await store.add({
      name: ' 家里的 \n 台式机 ',
      origin: 'http://192.168.1.5:9010',
      deviceId: 'd1',
      session: 'SECRET-1',
    })
    expect(added).toMatchObject({ name: '家里的 台式机', origin: 'http://192.168.1.5:9010', lastConnectedAt: 1000 })
    expect(added).not.toHaveProperty('session')
    const raw = readFileSync(file, 'utf8')
    expect(raw).not.toContain('SECRET-1')
    expect(statSync(file).mode & 0o777).toBe(0o600)
    expect(await store.session(added.id)).toBe('SECRET-1')
    now = 2000
    const reloaded = new ConnectionStore(file, cipher, () => now)
    expect(reloaded.list()).toEqual([added])
    expect(await reloaded.session(added.id)).toBe('SECRET-1')
  })

  it('撤销后重新配对：之后连不上也记得已撤销，重配后换会话，保留名字和 ID', async () => {
    const file = storeFile()
    const store = new ConnectionStore(file, cipher)
    const first = await store.add({ name: 'A', origin: 'https://desk.x.ts.net', deviceId: 'd1', session: 's1' })
    expect(first.revoked).toBe(false)
    store.failed(first.id, '主机撤销了这台电脑的配对', true)
    store.failed(first.id, '连接超时')
    expect(new ConnectionStore(file, cipher).get(first.id)).toMatchObject({ lastError: '连接超时', revoked: true })
    const again = await store.add({ name: 'B', origin: 'https://desk.x.ts.net', deviceId: 'd2', session: 's2' })
    expect(again).toMatchObject({ id: first.id, name: 'A', deviceId: 'd2', lastError: null, revoked: false })
    expect(await store.session(first.id)).toBe('s2')
    expect(store.list()).toHaveLength(1)
  })

  it('改名、记最近打开、连上和连不上、删', async () => {
    let now = 10
    const file = storeFile()
    const store = new ConnectionStore(file, cipher, () => now)
    const a = await store.add({ name: 'A', origin: 'http://10.0.0.2:9010', deviceId: 'd1', session: 's1' })
    const b = await store.add({ name: 'B', origin: 'http://10.0.0.3:9010', deviceId: 'd2', session: 's2' })
    expect(store.lastOpenedId).toBe(a.id)
    store.opened(b.id)
    expect(store.lastOpenedId).toBe(b.id)
    expect(store.rename(a.id, '   ')).toBeNull()
    expect(store.rename(a.id, '书房')?.name).toBe('书房')
    store.failed(a.id, '连接超时')
    expect(store.get(a.id)?.lastError).toBe('连接超时')
    store.failed(a.id, '与主机的连接已中断')
    expect(new ConnectionStore(file, cipher).get(a.id)?.lastError).toEqual({
      zh: '与主机的连接已中断',
      en: 'Connection to the host lost',
    })
    now = 99
    store.connected(a.id)
    expect(store.get(a.id)).toMatchObject({ lastError: null, lastConnectedAt: 99 })
    expect(store.remove(b.id)).toBe(true)
    expect(store.remove(b.id)).toBe(false)
    expect(store.lastOpenedId).toBe(a.id)
  })

  it('会话解不开时当没有（换了钥匙串）', async () => {
    const file = storeFile()
    const store = new ConnectionStore(file, cipher)
    const a = await store.add({ name: 'A', origin: 'http://10.0.0.2:9010', deviceId: 'd1', session: 's1' })
    const other = new ConnectionStore(file, {
      ...cipher,
      decrypt: async () => {
        throw new Error('no key')
      },
    })
    expect(await other.session(a.id)).toBeNull()
  })

  it('钥匙换过时解出来后重新加密存一次', async () => {
    const file = storeFile()
    const store = new ConnectionStore(file, cipher)
    const a = await store.add({ name: 'A', origin: 'http://10.0.0.2:9010', deviceId: 'd1', session: 's1' })
    let encrypted = 0
    const rotating = new ConnectionStore(file, {
      encrypt: async (text) => {
        encrypted += 1
        return cipher.encrypt(text)
      },
      decrypt: async (data) => ({ ...(await cipher.decrypt(data)), shouldReEncrypt: true }),
    })
    expect(await rotating.session(a.id)).toBe('s1')
    expect(encrypted).toBe(1)
  })

  it('更新密文写入失败后，记录错误也不会覆盖原登录', async () => {
    const file = storeFile()
    const store = new ConnectionStore(file, cipher)
    const { id } = await store.add({ name: 'A', origin: 'https://desk.invalid', deviceId: 'd1', session: 's1' })
    const rotating = new ConnectionStore(file, {
      encrypt: async () => Buffer.from('replacement'),
      decrypt: async (data) => ({ ...(await cipher.decrypt(data)), shouldReEncrypt: true }),
    })
    mkdirSync(`${file}.tmp`)
    expect(await rotating.session(id)).toBeNull()
    rmSync(`${file}.tmp`, { recursive: true })
    rotating.failed(id, '读取失败')
    expect(await new ConnectionStore(file, cipher).session(id)).toBe('s1')
  })

  it('文件坏了当空列表', () => {
    const store = new ConnectionStore(join(storeFile(), 'missing.json'), cipher)
    expect(store.list()).toEqual([])
    expect(store.lastOpenedId).toBeNull()
  })
})
