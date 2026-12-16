import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import type { UploadItemInput } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { chunks, makeLibrary, tempDir } from './testing.ts'
import { UPLOAD_GONE, Uploads } from './uploads.ts'

const PROJECT = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
let scratch: ReturnType<typeof tempDir>
let env: ReturnType<typeof makeLibrary>
let uploads: Uploads
let clock: number

beforeEach(() => {
  scratch = tempDir()
  env = makeLibrary(path.join(scratch.dir, 'storage'))
  clock = 1_000_000
  uploads = new Uploads({ db: env.db, gate: env.gate, ingest: env.ingest, now: () => clock })
})

afterEach(() => {
  scratch.remove()
})

const content = Buffer.from('0123456789abcdefghij')
const sha = (buffer: Buffer) => createHash('sha256').update(buffer).digest('hex')

const sampleOf = (buffer: Buffer) => ({
  head: buffer.subarray(0, 16 * 1024).toString('base64'),
  tail: buffer.subarray(Math.max(0, buffer.length - 16 * 1024)).toString('base64'),
})

async function start(name = 'r01.mov', size = content.length, lastModified = 42, projectId = PROJECT, bytes = content) {
  const created = await uploads.create({ name, size, lastModified, projectId, ...sampleOf(bytes) })
  if (!created.ok) throw new Error(created.error)
  return created.session
}

describe('续传', () => {
  it('分几段传完：按内容哈希存进存储，记下素材', async () => {
    const session = await start()
    expect(session).toMatchObject({ offset: 0, state: 'queued', projectId: PROJECT })
    const first = await uploads.append(session.id, 0, chunks(content.subarray(0, 8)))
    expect(first).toMatchObject({ ok: true, session: { offset: 8 }, record: null })
    const last = await uploads.append(session.id, 8, chunks(content.subarray(8, 15), content.subarray(15)))
    if (!last.ok || !last.record) throw new Error('没传完')
    expect(last.session).toMatchObject({ state: 'done', offset: content.length, duplicate: false })
    const hash = sha(content)
    expect(last.record).toMatchObject({ hash, name: 'r01.mov', kind: 'screen', projectId: PROJECT, media: 'video' })
    const stored = env.gate.path(`files/${hash.slice(0, 2)}/${hash}.mov`)
    expect(readFileSync(stored)).toEqual(content)
    expect(readdirSync(env.gate.path('uploads'))).toEqual([])
    expect(env.added).toEqual([last.record.id])
  })

  it('传文件夹：记下每个文件在文件夹里的路径，按它猜种类、能搜到；内容一样的补记路径；路径不对的不收', async () => {
    const created = await uploads.create({
      name: 'clip.mov',
      size: content.length,
      lastModified: 42,
      folderPath: '录屏/第一天/clip.mov',
      ...sampleOf(content),
    })
    if (!created.ok) throw new Error(created.error)
    expect(created.session.folderPath).toBe('录屏/第一天/clip.mov')
    const loose = await start('clip.mov', content.length, 42, PROJECT)
    expect(loose.id).not.toBe(created.session.id)
    const done = await uploads.append(created.session.id, 0, chunks(content))
    if (!done.ok || !done.record) throw new Error('没传完')
    expect(done.record).toMatchObject({ folderPath: '录屏/第一天/clip.mov', kind: 'screen' })
    expect(env.library.list({ query: '第一天/' }).records.map((record) => record.id)).toEqual([done.record.id])
    expect(env.library.inFolder('录屏').map((record) => record.id)).toEqual([done.record.id])
    expect(env.library.inFolder('录').map((record) => record.id)).toEqual([])
    const plain = Buffer.from('a single picture')
    const single = await start('a.png', plain.length, 1, PROJECT, plain)
    const first = await uploads.append(single.id, 0, chunks(plain))
    if (!first.ok || !first.record) throw new Error('没传完')
    expect(first.record.folderPath).toBe(null)
    const again = await uploads.create({
      name: 'a.png',
      size: plain.length,
      folderPath: '参考/a.png',
      ...sampleOf(plain),
    })
    if (!again.ok) throw new Error(again.error)
    expect(await uploads.append(again.session.id, 0, chunks(plain))).toMatchObject({ session: { duplicate: true } })
    expect(env.library.get(first.record.id)?.folderPath).toBe('参考/a.png')
    for (const folderPath of ['a.png', '../a.png', '参考//a.png', '参考/b.png', '/参考/a.png']) {
      expect(await uploads.create({ name: 'a.png', size: plain.length, folderPath })).toMatchObject({ ok: false })
    }
  })

  it('随机内容的 .bin 记成其他，不带 ffprobe 猜的宽高', async () => {
    const session = await start('random.bin')
    const done = await uploads.append(session.id, 0, chunks(content))
    if (!done.ok || !done.record) throw new Error('没传完')
    expect(done.record).toMatchObject({ media: 'other', kind: 'other', width: null, height: null, duration: null })
  })

  it('同一个文件再选一次接着原来的传，只补没传完的部分', async () => {
    const session = await start()
    await uploads.append(session.id, 0, chunks(content.subarray(0, 12)))
    const again = await start()
    expect(again).toMatchObject({ id: session.id, offset: 12 })
    expect(await uploads.ofProject(PROJECT)).toMatchObject([{ id: session.id }])
    const done = await uploads.append(session.id, 12, chunks(content.subarray(12)))
    expect(done).toMatchObject({ ok: true, session: { state: 'done' } })
    expect(await uploads.ofProject(PROJECT)).toEqual([])
  })

  it('另一个项目里选了名字、大小、修改时间都一样的文件：另起一次上传，记在那个项目', async () => {
    const other = 'prj_01BX5ZZKBKACTAV9WEVGEMMVRZ'
    const first = await start()
    await uploads.append(first.id, 0, chunks(content.subarray(0, 12)))
    const second = await start('r01.mov', content.length, 42, other)
    expect(second).toMatchObject({ offset: 0, projectId: other })
    expect(second.id).not.toBe(first.id)
  })

  it('名字、大小、修改时间一样但字节不一样的文件不接着别人的传，不拼出混在一起的内容', async () => {
    const big = Buffer.alloc(40 * 1024, 1)
    const changed = Buffer.from(big)
    changed[3] = 2
    const tailChanged = Buffer.from(big)
    tailChanged[big.length - 3] = 2
    const first = await start('r01.mov', big.length, 42, PROJECT, big)
    await uploads.append(first.id, 0, chunks(big.subarray(0, 20 * 1024)))
    const head = await start('r01.mov', big.length, 42, PROJECT, changed)
    const tail = await start('r01.mov', big.length, 42, PROJECT, tailChanged)
    expect(new Set([first.id, head.id, tail.id]).size).toBe(3)
    expect(head.offset).toBe(0)
    const done = await uploads.append(head.id, 0, chunks(changed))
    if (!done.ok || !done.record) throw new Error('没传完')
    expect(done.record.hash).toBe(sha(changed))
    const again = await start('r01.mov', big.length, 42, PROJECT, big)
    expect(again).toMatchObject({ id: first.id, offset: 20 * 1024 })
  })

  it('中途断了：已经收到的字节留着，位置对不上时回服务端已有的字节数', async () => {
    const session = await start()
    const broken = new Readable({ read() {} })
    const appending = uploads.append(session.id, 0, broken)
    broken.push(content.subarray(0, 5))
    while ((await uploads.session(session.id))?.offset !== 5) await new Promise((resolve) => setImmediate(resolve))
    broken.destroy(new Error('连接断了'))
    await appending
    expect((await uploads.session(session.id))?.offset).toBe(5)
    const stale = await uploads.append(session.id, 0, chunks(content))
    expect(stale).toMatchObject({ ok: false, reason: 'offset', session: { offset: 5 } })
    const done = await uploads.append(session.id, 5, chunks(content.subarray(5)))
    if (!done.ok || !done.record) throw new Error('没传完')
    expect(done.record.hash).toBe(sha(content))
  })

  it('内容一样的文件只存一份，第二次传算重复，记下这个项目也带进来过', async () => {
    const first = await start('a.mov')
    const a = await uploads.append(first.id, 0, chunks(content))
    const other = 'prj_01BX5ZZKBKACTAV9WEVGEMMVRZ'
    const created = await uploads.create({ name: 'b.mov', size: content.length, lastModified: 7, projectId: other })
    if (!created.ok || !a.ok || !a.record) throw new Error('建不了')
    const b = await uploads.append(created.session.id, 0, chunks(content))
    expect(b).toMatchObject({ ok: true, session: { state: 'done', duplicate: true, assetId: a.record.id } })
    expect(env.library.all()).toHaveLength(1)
    expect(env.library.projectsOf(a.record.id)).toEqual([PROJECT, other])
    expect(readdirSync(env.gate.path('uploads'))).toEqual([])
  })

  it('连接在开始写之前就断了：不卡住，什么都没收到', async () => {
    const session = await start()
    const gone = new Readable({ read() {} })
    gone.destroy(new Error('连接断了'))
    const result = await uploads.append(session.id, 0, gone)
    expect(result).toMatchObject({ ok: true, session: { offset: 0 } })
    const done = await uploads.append(session.id, 0, chunks(content))
    expect(done).toMatchObject({ ok: true, session: { state: 'done' } })
  })

  it('多出来的字节不收', async () => {
    const session = await start()
    const result = await uploads.append(session.id, 0, chunks(content, 'extra'))
    expect(result).toMatchObject({ ok: false, reason: 'failed', error: '收到的字节数超过文件大小' })
    expect((await uploads.session(session.id))?.state).toBe('uploading')
  })

  it('存储在换目录时不写，正在写的停下；换完接着传', async () => {
    const session = await start()
    const slow = new Readable({ read() {} })
    const appending = uploads.append(session.id, 0, slow)
    slow.push(content.subarray(0, 4))
    while ((await uploads.session(session.id))?.offset !== 4) await new Promise((resolve) => setImmediate(resolve))
    const paused = env.gate.apply({ config: env.gate.config, moving: true })
    slow.push(content.subarray(4, 6))
    slow.push(null)
    expect(await appending).toMatchObject({ ok: false, reason: 'moving' })
    await paused
    const offset = (await uploads.session(session.id))?.offset ?? -1
    expect(offset).toBeGreaterThanOrEqual(4)
    expect(await uploads.append(session.id, offset, chunks(content.subarray(offset)))).toMatchObject({
      ok: false,
      reason: 'moving',
    })
    await env.gate.apply({ config: env.gate.config, moving: false })
    const done = await uploads.append(session.id, offset, chunks(content.subarray(offset)))
    if (!done.ok || !done.record) throw new Error('没传完')
    expect(done.record.hash).toBe(sha(content))
  })

  it('放弃时删掉传了一半的文件；太久没动的自动清掉', async () => {
    const session = await start()
    await uploads.append(session.id, 0, chunks(content.subarray(0, 3)))
    const part = env.gate.path(`uploads/${session.id}.part`)
    expect(existsSync(part)).toBe(true)
    await uploads.cancel(session.id)
    expect(existsSync(part)).toBe(false)
    expect(await uploads.append(session.id, 3, chunks('x'))).toEqual({
      ok: false,
      reason: 'gone',
      error: UPLOAD_GONE(),
      session: null,
    })
    const stale = await start('old.mov')
    await uploads.append(stale.id, 0, chunks(content.subarray(0, 3)))
    clock += 8 * 24 * 60 * 60 * 1000
    expect(await uploads.sweep()).toBe(1)
    expect(await uploads.session(stale.id)).toMatchObject({ state: 'failed', expired: true, offset: 0 })
    expect(existsSync(env.gate.path(`uploads/${stale.id}.part`))).toBe(false)
    clock += 8 * 24 * 60 * 60 * 1000
    await uploads.sweep()
    expect(await uploads.session(stale.id)).toBeNull()
  })

  it('名字、大小不对的不建', async () => {
    expect(await uploads.create({ name: ' ', size: 3 })).toEqual({ ok: false, error: '文件名不能为空' })
    expect(await uploads.create({ name: 'a', size: 0 })).toEqual({ ok: false, error: '文件为空' })
  })
})

describe('上传批次', () => {
  const item = (name: string, bytes: Buffer, folderPath: string | null = null) => ({
    name,
    size: bytes.length,
    lastModified: 7,
    folderPath,
    ...sampleOf(bytes),
  })
  const target = { kind: 'library', projectId: PROJECT }

  async function batch(items: UploadItemInput[], device = 'dev-a') {
    const created = await uploads.createBatch(
      { target, projectId: PROJECT, folder: '录屏', backend: 'browser', items },
      device,
    )
    if (!created.ok) throw new Error(created.error)
    return created
  }

  it('预报哈希：素材库已有相同内容就直接记成已有，不收字节；没有的收尾时核对哈希', async () => {
    const first = await batch([item('a.mov', content)])
    const firstId = (first.items[0] as { id: string }).id
    await uploads.append(firstId, 0, chunks(content), 'dev-a')
    const again = await batch([item('copy.mov', content, '录屏/copy.mov')])
    const againId = (again.items[0] as { id: string }).id
    expect(await uploads.precheck(againId, 'nothex')).toBeNull()
    const checked = await uploads.precheck(againId, sha(content))
    expect(checked).toMatchObject({ state: 'done', duplicate: true })
    const other = Buffer.from('another file body')
    const fresh = await batch([item('b.mov', other)])
    const freshId = (fresh.items[0] as { id: string }).id
    expect(await uploads.precheck(freshId, sha(content.subarray(1)))).toMatchObject({ state: 'queued' })
    const result = await uploads.append(freshId, 0, chunks(other), 'dev-a')
    expect(result).toMatchObject({ ok: false, reason: 'failed' })
  })

  it('从头重传：清掉收到的字节；文件变了大小时照新的大小收', async () => {
    const created = await batch([item('edit.mov', content)])
    const id = (created.items[0] as { id: string }).id
    await uploads.append(id, 0, chunks(content.subarray(0, 5)), 'dev-a')
    const longer = Buffer.concat([content, Buffer.from(' and more')])
    const restarted = await uploads.itemAction(id, 'restart', {
      size: longer.length,
      lastModified: 7,
      ...sampleOf(longer),
    })
    expect(restarted).toMatchObject({ state: 'queued', offset: 0, size: longer.length })
    expect(await uploads.append(id, 0, chunks(longer), 'dev-a')).toMatchObject({ ok: true, session: { state: 'done' } })
    const bad = await batch([item('bad.mov', content)])
    const badId = (bad.items[0] as { id: string }).id
    expect(await uploads.itemAction(badId, 'restart', { size: -3 })).toMatchObject({ size: content.length })
  })

  it('整批登记：每个文件一条，排着的是 queued；计数和字节从服务端算', async () => {
    const a = Buffer.from('aaaa')
    const b = Buffer.from('bbbbbbbb')
    const created = await batch([item('a.mov', a, '录屏/a.mov'), item('b.mov', b, '录屏/b.mov')])
    expect(created.items.map((entry) => [entry.state, entry.ordinal, entry.batchId])).toEqual([
      ['queued', 0, created.batch.id],
      ['queued', 1, created.batch.id],
    ])
    expect(created.batch).toMatchObject({ deviceId: 'dev-a', state: 'active', counts: { total: 2, queued: 2 } })
    await uploads.append((created.items[0] as { id: string }).id, 0, chunks(a), 'dev-a')
    const summary = await uploads.summary(created.batch.id)
    expect(summary).toMatchObject({ counts: { done: 1, queued: 1 }, bytes: { total: 12, received: 4 } })
    const page = await uploads.items(created.batch.id, 0, 1)
    expect(page.items.map((entry) => entry.name)).toEqual(['a.mov'])
    expect(page.next).toBe(1)
  })

  it('登记时并进没传完的会话，已收的字节留着；坏的文件记成失败、不挡别的', async () => {
    const old = await start()
    await uploads.append(old.id, 0, chunks(content.subarray(0, 5)))
    const created = await batch([
      { name: 'r01.mov', size: content.length, lastModified: 42, ...sampleOf(content) },
      { name: 'empty.mov', size: 0, lastModified: 1 },
    ])
    expect(created.items[0]).toMatchObject({ id: old.id, offset: 5, batchId: created.batch.id })
    expect(created.items[1]).toMatchObject({ state: 'failed', error: '文件为空' })
  })

  it('从别的设备暂停：送字节的那台下一段收到 paused；继续后接着传', async () => {
    const created = await batch([item('a.mov', content)])
    const id = (created.items[0] as { id: string }).id
    await uploads.append(id, 0, chunks(content.subarray(0, 4)), 'dev-a')
    await uploads.batchAction(created.batch.id, 'pause')
    expect(await uploads.append(id, 4, chunks(content.subarray(4)), 'dev-a')).toMatchObject({
      ok: false,
      reason: 'paused',
    })
    expect((await uploads.summary(created.batch.id))?.state).toBe('paused')
    await uploads.batchAction(created.batch.id, 'resume')
    expect(await uploads.session(id)).toMatchObject({ state: 'uploading', offset: 4 })
    expect(await uploads.append(id, 4, chunks(content.subarray(4)), 'dev-a')).toMatchObject({
      ok: true,
      session: { state: 'done' },
    })
  })

  it('租约：一台在送时另一台送回 leased、不写盘；租约过了换人', async () => {
    const created = await batch([item('a.mov', content)])
    const id = (created.items[0] as { id: string }).id
    await uploads.append(id, 0, chunks(content.subarray(0, 4)), 'dev-a')
    expect(await uploads.append(id, 4, chunks(content.subarray(4, 8)), 'dev-b')).toMatchObject({
      ok: false,
      reason: 'leased',
      session: { offset: 4 },
    })
    clock += 61_000
    expect(await uploads.append(id, 4, chunks(content.subarray(4, 8)), 'dev-b')).toMatchObject({
      ok: true,
      session: { offset: 8 },
    })
  })

  it('同一台设备的两个页面各占各的租约：在送的记着是谁，另一个送回 leased；租约过了不再记', async () => {
    const created = await batch([item('a.mov', content)])
    const id = (created.items[0] as { id: string }).id
    await uploads.append(id, 0, chunks(content.subarray(0, 4)), 'dev-a', 'tab1')
    expect(await uploads.session(id)).toMatchObject({ sender: 'dev-a#tab1' })
    expect(await uploads.append(id, 4, chunks(content.subarray(4, 8)), 'dev-a', 'tab2')).toMatchObject({
      ok: false,
      reason: 'leased',
    })
    expect(await uploads.append(id, 4, chunks(content.subarray(4, 8)), 'dev-a', 'tab1')).toMatchObject({
      ok: true,
      session: { offset: 8, sender: 'dev-a#tab1' },
    })
    clock += 61_000
    expect(await uploads.session(id)).toMatchObject({ sender: null })
  })

  it('取消整批：没传完的删掉，传完的留着；一条不剩就删批次', async () => {
    const a = Buffer.from('aaaa')
    const created = await batch([item('a.mov', a), item('b.mov', content)])
    const [first, second] = created.items as { id: string }[]
    await uploads.append(first?.id as string, 0, chunks(a))
    await uploads.append(second?.id as string, 0, chunks(content.subarray(0, 3)))
    await uploads.batchAction(created.batch.id, 'cancel')
    expect(await uploads.session(second?.id as string)).toBeNull()
    expect(existsSync(env.gate.path(`uploads/${second?.id}.part`))).toBe(false)
    expect((await uploads.summary(created.batch.id))?.counts).toMatchObject({ total: 1, done: 1 })
    await uploads.clearFinished()
    expect(await uploads.summary(created.batch.id)).toBeNull()
  })

  it('刷新后重选：按指纹认领本批没传完的，换成这台设备', async () => {
    const created = await batch([item('a.mov', content, '录屏/a.mov')], 'dev-a')
    const claimed = await uploads.claim(
      created.batch.id,
      [item('a.mov', content, '录屏/a.mov'), item('a.mov', Buffer.from('other bytes here!!!!'), '录屏/a.mov')],
      'dev-b',
    )
    expect(claimed.matches.map((match) => match?.id ?? null)).toEqual([created.items[0]?.id, null])
    expect((await uploads.summary(created.batch.id))?.deviceId).toBe('dev-b')
  })

  it('完成的批次 24 小时后不再列出；没开始的 7 天后清掉', async () => {
    const a = Buffer.from('aaaa')
    const done = await batch([item('a.mov', a)])
    await uploads.append((done.items[0] as { id: string }).id, 0, chunks(a))
    const waiting = await batch([item('w.mov', content)])
    clock += 25 * 60 * 60 * 1000
    expect((await uploads.batches()).map((entry) => entry.id)).toEqual([waiting.batch.id])
    clock += 7 * 24 * 60 * 60 * 1000
    await uploads.sweep()
    const expired = await uploads.summary(waiting.batch.id)
    expect(expired).toMatchObject({ state: 'done', counts: { expired: 1, failed: 0 }, bytes: { received: 0 } })
    clock += 25 * 60 * 60 * 1000
    expect((await uploads.batches()).map((entry) => entry.id)).toEqual([waiting.batch.id])
    const [gone] = (await uploads.items(waiting.batch.id, 0, 10)).items
    expect(await uploads.itemAction(gone?.id ?? '', 'retry')).toMatchObject({ state: 'failed', expired: true })
    expect(await uploads.claim(waiting.batch.id, [item('w.mov', content)], 'dev-b')).toEqual({ matches: [null] })
    await uploads.clearFinished()
    expect(await uploads.summary(waiting.batch.id)).toBeNull()
  })

  it('事件：条目状态变了推 upload-item，批次推 uploads-changed', async () => {
    const seen: string[] = []
    uploads = new Uploads({
      db: env.db,
      gate: env.gate,
      ingest: env.ingest,
      now: () => clock,
      onEvent: (event) => seen.push(event.type === 'upload-item' ? `item:${event.item.state}` : 'batch'),
    })
    const created = await batch([item('a.mov', content)])
    await uploads.itemAction((created.items[0] as { id: string }).id, 'pause')
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(seen).toContain('batch')
    expect(seen).toContain('item:paused')
  })
})
