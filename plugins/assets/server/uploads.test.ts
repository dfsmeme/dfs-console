import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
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
    expect(session).toMatchObject({ offset: 0, state: 'uploading', projectId: PROJECT })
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
    expect((await uploads.pending()).map((pending) => pending.id)).toEqual([session.id])
    const done = await uploads.append(session.id, 12, chunks(content.subarray(12)))
    expect(done).toMatchObject({ ok: true, session: { state: 'done' } })
    expect(await uploads.pending()).toEqual([])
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
    clock += 8 * 24 * 60 * 60 * 1000
    expect(await uploads.sweep()).toBe(1)
    expect(await uploads.session(stale.id)).toBeNull()
  })

  it('名字、大小不对的不建', async () => {
    expect(await uploads.create({ name: ' ', size: 3 })).toEqual({ ok: false, error: '文件名不能为空' })
    expect(await uploads.create({ name: 'a', size: 0 })).toEqual({ ok: false, error: '文件为空' })
  })
})
