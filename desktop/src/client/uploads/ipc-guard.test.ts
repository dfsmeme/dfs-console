import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { uploadChannels } from '@dfs/contracts/uploads'
import { afterEach, describe, expect, it } from 'vitest'
import { buildEntries, type EntryDeps } from '../upload-entries.ts'
import { checkSender, parseAddEntries, parseRef } from './ipc-guard.ts'
import { QUEUE_MAX_AGE_MS, type QueueEntry, QueueStore } from './store.ts'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('上传的 IPC 只认主机页面的主框架', () => {
  it('本机窗口和已配对工作台的上传调用、状态推送互不占用', () => {
    const names = [true, false].flatMap((local) => Object.values(uploadChannels(local)))
    expect(new Set(names).size).toBe(names.length)
  })
  const mainFrame = { origin: 'http://host:9017' }
  const contents = { mainFrame }
  const remote = { id: 'conn-1', contents }

  it('同一个页面、主框架、同源才认', () => {
    expect(checkSender({ sender: contents, senderFrame: mainFrame }, remote, 'http://host:9017/')).toBe('conn-1')
  })

  it('子框架、别的页面、别的源都不认', () => {
    const child = { origin: 'http://host:9017' }
    expect(checkSender({ sender: contents, senderFrame: child }, remote, 'http://host:9017')).toBeNull()
    expect(checkSender({ sender: {}, senderFrame: mainFrame }, remote, 'http://host:9017')).toBeNull()
    expect(checkSender({ sender: contents, senderFrame: mainFrame }, remote, 'http://other:9017')).toBeNull()
    expect(checkSender({ sender: contents, senderFrame: mainFrame }, null, 'http://host:9017')).toBeNull()
  })

  it('条目里的路径必须是绝对路径，类型不对整批不收', () => {
    const good = { name: 'a', size: 1, lastModified: 0, type: '', folderPath: null, path: '/x/a', spool: null }
    expect(parseAddEntries([good])).toHaveLength(1)
    expect(parseAddEntries([{ ...good, path: 'x/a' }])).toBeNull()
    expect(parseAddEntries([{ ...good, size: -1 }])).toBeNull()
    expect(parseAddEntries([])).toBeNull()
    expect(parseAddEntries('nope')).toBeNull()
    expect(parseRef({ batch: 'b' })).toEqual({ batch: 'b' })
    expect(parseRef({ batch: '' })).toBeNull()
    expect(parseRef({ item: 'u', batch: 'b' })).toBeNull()
    const item = { batchId: 'b', itemId: 'u' }
    expect(parseRef(item)).toEqual(item)
    expect(parseRef({ ...item, batchId: '' })).toBeNull()
    expect(parseRef({ ...item, batch: 'b' })).toBeNull()
    expect(parseRef({ item: 'u', batchId: 'b' })).toBeNull()
  })
})

describe('页面交来的文件', () => {
  const deps = (written: Uint8Array[]): EntryDeps => ({
    pathOf: (file) => (file.name === 'local.txt' ? '/home/me/local.txt' : ''),
    spoolOpen: async () => 'spool-1',
    spoolWrite: async (_id, bytes) => {
      written.push(bytes)
      return true
    },
    spoolClose: async () => true,
  })

  it('有本机路径的直接用路径，没有的写进暂存', async () => {
    const written: Uint8Array[] = []
    const entries = await buildEntries(
      [new File(['abc'], 'local.txt'), new File(['xyz'], 'pasted.png')],
      [null, 'dir/pasted.png'],
      deps(written),
    )
    expect(entries[0]).toMatchObject({ path: '/home/me/local.txt', spool: null })
    expect(entries[1]).toMatchObject({ path: null, spool: 'spool-1', folderPath: 'dir/pasted.png' })
    expect(Buffer.concat(written).toString()).toBe('xyz')
  })

  it('不是 File 的东西（伪造的对象、路径字符串）不收', async () => {
    await expect(buildEntries([{ name: 'a', size: 1 }], [], deps([]))).rejects.toThrow(TypeError)
    await expect(buildEntries(['/etc/passwd'], [], deps([]))).rejects.toThrow(TypeError)
    await expect(buildEntries([], [], deps([]))).rejects.toThrow(TypeError)
  })
})

describe('上传队列文件', () => {
  const entry = (itemId: string, addedAt: number, spool: string | null = null): QueueEntry => ({
    itemId,
    batchId: 'b',
    name: itemId,
    size: 1,
    folderPath: null,
    path: '/x',
    spool,
    identity: null,
    sample: null,
    sha256: null,
    state: 'queued',
    error: null,
    fixes: [],
    priority: 0,
    addedAt,
  })

  it('只有自己能读；超过 7 天的丢掉，连同它的暂存文件', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dfs-upstore-'))
    dirs.push(dir)
    let now = QUEUE_MAX_AGE_MS + 1000
    const store = new QueueStore(dir, () => now)
    store.save('conn-1', [entry('old', 0, 'spool-old'), entry('new', now)])
    expect(statSync(join(dir, 'conn-1.json')).mode & 0o777).toBe(0o600)
    expect(JSON.parse(readFileSync(join(dir, 'conn-1.json'), 'utf8')).entries).toHaveLength(2)
    now += 2000
    expect(store.load('conn-1').map((kept) => kept.itemId)).toEqual(['new'])
    store.save('conn-1', [])
    expect(store.connections()).toEqual([])
    expect(() => store.load('../etc')).not.toThrow()
    expect(store.load('../etc')).toEqual([])
  })
})
