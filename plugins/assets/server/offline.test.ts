import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { copyFile, link } from 'node:fs/promises'
import path from 'node:path'
import { newProjectId, type RemoteReadRequest, remoteRef } from '@dfs/contracts'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { type OfflineAction, offlineTotals } from '../shared/offline.ts'
import { sha256Text } from './hash.ts'
import { Library } from './library.ts'
import type { AssetTools } from './mcp.ts'
import { OfflineAssets } from './offline.ts'
import type { OfflineDeps } from './offline-index.ts'
import { Originals } from './originals.ts'
import { answerRemoteRead, Disconnected, RemoteAssets } from './remote-assets.ts'
import { REMOTE_PREVIEW_CHUNK } from './remote-preview.ts'
import { makeLibrary, tempDir, videoRecord, writeFile } from './testing.ts'
import { Uploads } from './uploads.ts'

vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>()
  return { ...fs, link: vi.fn(fs.link), copyFile: vi.fn(fs.copyFile) }
})

const A = newProjectId()
const B = newProjectId()
const R = remoteRef('studio', A)
const payload = Buffer.alloc(REMOTE_PREVIEW_CHUNK + 1111, 13)
const hash = sha256Text(payload)
const movie = videoRecord('同名.mp4', A, { hash, size: payload.length, ext: '.mp4', folderPath: '开箱/素材/同名.mp4' })
let scratch: ReturnType<typeof tempDir>
let source: ReturnType<typeof makeLibrary>
let origin: Originals
let env: ReturnType<typeof makeLibrary>
let deps: OfflineDeps
let offline: OfflineAssets
let online = true
let interrupt = false
let key = 'A-1'
let free = 0
let corrupt = false
let version: 'current' | 'old' | 'preview' | 'error' = 'current'
const offsets: number[] = []
const added: string[] = []
beforeEach(() => {
  offsets.length = added.length = 0
  online = true
  interrupt = corrupt = false
  version = 'current'
  key = 'A-1'
  free = 4 * payload.length
  scratch = tempDir()
  source = makeLibrary(path.join(scratch.dir, 'studio'))
  env = makeLibrary(path.join(scratch.dir, 'laptop'))
  source.library.insert(movie)
  source.library.replaceRefs(A, [{ assetId: movie.id, path: 'references/同名.mp4' }])
  writeFile(source.gate.path(movie.fileKey), payload)
  origin = new Originals(source.db, source.library, source.gate)
  const host = {
    available: true,
    post: async (_path: string, input: unknown) => {
      const request = (input as RemoteReadRequest).request as { op: string; offset?: number }
      if (interrupt && request.op === 'original' && request.offset === REMOTE_PREVIEW_CHUNK) online = false
      const result = online
        ? await answerRemoteRead(
            {
              library: source.library,
              originals: version === 'old' ? undefined : origin,
              tools: {} as AssetTools,
              thumbnail: async () => null,
            },
            { request, machine: 'laptop', projects: [A] },
          )
        : null
      if (result && typeof request.offset === 'number') {
        offsets.push(request.offset)
        if (corrupt)
          (result as { data: string }).data = Buffer.alloc(payload.length - request.offset).toString('base64')
      }
      const response =
        request.op === 'original' && version === 'preview'
          ? { preview: { state: 'ready', data: 'YQ==' } }
          : request.op === 'original' && version === 'error'
            ? { error: 'unknown' }
            : result
      return Response.json({
        machines: [
          { machine: 'studio', name: 'studio', scope: [{ project: A, key }], online, ok: online, result: response },
        ],
      })
    },
  }
  deps = {
    originals: new Originals(env.db, env.library, env.gate),
    uploads: new Uploads(env),
    remote: new RemoteAssets(host, scratch.dir),
    uses: { find: async () => ({ uses: [], unanswered: [] }), inProject: async () => ({ ids: [], unanswered: [] }) },
    projects: { destinations: async () => [A, B].map((id) => ({ id, name: id, dir: null })) },
    add: async (project, id) => {
      added.push(project)
      env.library.replaceRefs(project, [{ assetId: id, path: 'references/同名.mp4' }])
    },
    forget: async () => {},
    free: async () => free,
  }
  offline = new OfflineAssets(deps)
})
afterEach(() => {
  source.db.close()
  env.db.close()
  scratch.remove()
})
async function run(action: OfflineAction, project = A as string, keys?: string[], version?: string) {
  const reply = await offline.execute({ action, project, keys, version })
  if (!reply.ok) throw new Error(reply.error)
  return reply
}
async function list(project?: string) {
  const view = (await run('list', project)).view
  if (!view) throw new Error('missing')
  return view
}
async function finish(state = 'done', project?: string) {
  await expect.poll(async () => (await run('status', project)).job?.status).toBe(state)
}
it('目标已占用不收字节，落盘失败保留完整分片，重开后独占复制再加入，不重传', async () => {
  const file = env.gate.path(movie.fileKey)
  const keys = (await list()).files.map((f) => f.key)
  writeFile(file, '用户文件')
  await run('add', A, keys)
  await finish('failed')
  expect(offsets).toEqual([])
  expect(readFileSync(file, 'utf8')).toBe('用户文件')
  rmSync(file)
  const unsupported = Object.assign(new Error('link'), { code: 'EOPNOTSUPP' })
  vi.mocked(link).mockRejectedValueOnce(unsupported)
  vi.mocked(copyFile).mockRejectedValueOnce(unsupported)
  await run('resume')
  await finish('failed')
  expect(existsSync(file)).toBe(false)
  expect(added).toEqual([])
  offline = new OfflineAssets({ ...deps, uploads: new Uploads(env) })
  expect((await list()).files[0]).toMatchObject({ offset: movie.size, state: 'info' })
  expect((await list()).job).toMatchObject({ status: 'failed', bytes: movie.size, done: 0 })
  vi.mocked(link).mockRejectedValueOnce(Object.assign(new Error('link'), { code: 'EPERM' }))
  await run('resume')
  await finish()
  expect(sha256Text(readFileSync(file))).toBe(hash)
  expect(added).toEqual([A])
  expect(offsets).toEqual([0, REMOTE_PREVIEW_CHUNK])
})
it('收齐后核验遇到读错，重开先核实再扣减，独占复制空间不足仍保留完整分片', async () => {
  const keys = (await list()).files.map((f) => f.key)
  vi.spyOn(env.ingest, 'commit').mockRejectedValueOnce(Object.assign(new Error('stat'), { code: 'EIO' }))
  await run('add', A, keys)
  await finish('failed')
  const row = env.db.prepare('SELECT state,part_key FROM uploads WHERE batch_id IS NULL').get()
  expect(row?.state).toBe('failed')
  expect((await run('status')).job).toMatchObject({ bytes: movie.size, done: 0 })
  const part = env.gate.path(String(row?.part_key))
  offline = new OfflineAssets({ ...deps, uploads: new Uploads(env) })
  free = 1111
  const view = await list()
  expect(view.job).toMatchObject({ done: 0, bytes: movie.size, status: 'failed' })
  expect(offlineTotals(view.files)).toMatchObject({ bytes: 0, space: 0 })
  expect((await list(B)).files[0]?.offset).toBe(0)
  vi.mocked(link).mockRejectedValueOnce(Object.assign(new Error('link'), { code: 'EXDEV' }))
  expect((await run('resume')).job?.bytes).toBe(movie.size)
  await finish('failed')
  expect((await list()).job?.error).toContain('空间')
  expect(sha256Text(readFileSync(part))).toBe(hash)
  expect(added).toEqual([])
  writeFileSync(part, Buffer.alloc(payload.length))
  expect(offlineTotals((await list()).files)).toMatchObject({ bytes: movie.size, space: movie.size })
  await expect(run('resume')).rejects.toThrow(/空间/)
  writeFileSync(part, payload)
  await run('resume')
  await finish()
  expect(offsets).toEqual([0, REMOTE_PREVIEW_CHUNK])
  expect(added).toEqual([A])
  expect(sha256Text(readFileSync(env.gate.path(movie.fileKey)))).toBe(hash)
})
it('下载丢失可续回原编号，远端失联时不报齐备，清理失效记录仍要核实来源和保留', async () => {
  const keys = (await list()).files.map((f) => f.key)
  await run('start', A, keys)
  await finish()
  const id = env.library.byHash(hash)?.id
  const dest = env.gate.path(movie.fileKey)
  rmSync(dest)
  offline = new OfflineAssets({ ...deps, uploads: new Uploads(env) })
  online = false
  expect((await list()).job?.status).toBe('failed')
  await expect(run('resume')).rejects.toThrow()
  online = true
  await run('resume')
  await finish()
  expect(env.library.byHash(hash)?.id).toBe(id)
  expect(sha256Text(readFileSync(dest))).toBe(hash)
  expect(offsets).toEqual([0, REMOTE_PREVIEW_CHUNK, 0, REMOTE_PREVIEW_CHUNK])
  rmSync(dest)
  expect((await run('inspect')).cache?.machines[0]?.missing).toBe(0)
  await run('release')
  online = false
  expect((await run('inspect')).cache?.machines[0]?.missing).toBe(0)
  online = true
  const cache = (await run('inspect')).cache
  expect(cache?.machines[0]).toMatchObject({ missing: 1, freeable: 0, size: 0 })
  writeFileSync(dest, Buffer.alloc(payload.length))
  await expect(run('clean', A, [], cache?.version)).rejects.toThrow()
  expect((await list()).files[0]).toMatchObject({ state: 'missing', unavailable: true })
  expect(readFileSync(dest)[0]).toBe(0)
  rmSync(dest)
  await run('clean', A, [], cache?.version)
  expect(env.library.byHash(hash)).toBeUndefined()
})
it('旧端仍能看列表，旧请求不发原件；未知请求或只有预览均不冒充原件', async () => {
  const browse = () => deps.remote.list({ machine: null, query: null, kind: null })
  expect((await browse()).machines[0]?.assets[0]?.membership).toBeUndefined()
  const selected = (await list()).files.map((f) => f.key)
  version = 'old'
  expect((await browse()).machines[0]?.assets[0]?.name).toBe(movie.name)
  expect((await list()).unsupported).toEqual(['studio'])
  await expect(run('start', A, selected)).rejects.toThrow()
  expect(offsets).toEqual([])
  for (const v of ['error', 'preview'] as const) {
    version = v
    await run('start', A, selected)
    await finish('failed')
    expect(env.library.count()).toBe(0)
    await run('cancel')
  }
  expect(added).toEqual([])
})
it('搜索子集不能代替已用或全部，核实过的自选项仍可用，重连后按完整清单核对', async () => {
  const other = videoRecord('第二项.mp4', A)
  source.library.insert(other)
  source.library.replaceRefs(
    A,
    [movie, other].map((f) => ({ assetId: f.id, path: f.name })),
  )
  env.library.insert({ ...movie, projectId: B })
  writeFile(env.gate.path(movie.fileKey), payload)
  await deps.remote.list({ machine: null, query: movie.name, kind: null, catalog: true })
  online = false
  const subset = await list(R)
  expect(subset).toMatchObject({ incomplete: true, usedIncomplete: true, files: [{ state: 'ready', used: true }] })
  const request = { action: 'start', project: R, keys: subset.files.map((f) => f.key) }
  for (const range of ['used', 'all', undefined])
    expect(await offline.execute({ ...request, range })).toMatchObject({ ok: false })
  expect(await offline.execute({ ...request, range: 'custom' })).toMatchObject({ ok: true })
  await finish('done', R)
  online = true
  expect((await list(R)).files.filter((f) => f.used)).toHaveLength(2)
  expect(await offline.execute({ ...request, range: 'all' })).toMatchObject({ ok: false })
  online = false
  expect(await list(R)).toMatchObject({ incomplete: false, usedIncomplete: false })
  online = true
  origin = new Originals(source.db, new Library(source.db), source.gate)
  await deps.remote.list({ machine: null, query: movie.name, kind: null, catalog: true })
  online = false
  expect(await list(R)).toMatchObject({ incomplete: true, usedIncomplete: true })
  expect(offsets).toEqual([])
})

it('不同机器的同 ID 项目区分，目录翻页、只关联、空间不足和按需加入均不多传', async () => {
  for (let i = 0; i < 499; i++) source.library.insert(videoRecord('同名.mp4', A))
  const view = await list()
  expect(view.files).toHaveLength(500)
  expect(view.files.some((f) => f.available)).toBe(false)
  const selected = view.files.find((f) => f.hash === hash)
  if (!selected) throw new Error('missing')
  const keys = [selected.key]
  expect(selected.folders[0]?.path).toBe('开箱/素材')
  expect((await list(R)).files.filter((f) => f.used)).toHaveLength(1)
  await run(
    'link',
    A,
    view.files.map((f) => f.key),
  )
  expect((await list()).files.filter((f) => f.available)).toHaveLength(500)
  expect((await list(B)).files.some((f) => f.linked)).toBe(false)
  expect(env.library.count()).toBe(0)
  free = payload.length - 1
  await expect(run('start', A, keys)).rejects.toThrow(/空间/)
  expect(offsets).toEqual([])
  free = payload.length
  await run('add', A, keys)
  await finish()
  expect(added).toEqual([A])
  expect(offsets).toEqual([0, REMOTE_PREVIEW_CHUNK])
  const local = env.library.byHash(hash)
  expect(local && sha256Text(readFileSync(env.gate.path(local.fileKey)))).toBe(hash)
  expect(env.library.refsOfProject(B)).toEqual([])
  const again = (await list()).files.filter((f) => f.hash === hash)
  expect(offlineTotals(again)).toMatchObject({ bytes: 0, space: 0, total: payload.length })
  await run(
    'start',
    A,
    again.map((f) => f.key),
  )
  await finish()
  expect(offsets).toHaveLength(2)
})
it('断线只记已收字节，暂停重开续传，换代不续，失败及取消不留引用', async () => {
  const files = (await list()).files
  const keys = files.map((f) => f.key)
  interrupt = true
  await run('start', A, keys)
  await finish('waiting')
  await run('pause')
  offline = new OfflineAssets({ ...deps, uploads: new Uploads(env) })
  const restored = await list()
  expect(restored.job).toMatchObject({ status: 'paused', bytes: REMOTE_PREVIEW_CHUNK })
  expect(restored.files[0]).toMatchObject({ state: 'info', unavailable: true })
  expect(env.library.count()).toBe(0)
  expect(await offline.execute({ action: 'resume', project: A })).toMatchObject({ ok: false, retryable: true })
  online = true
  interrupt = false
  rmSync(source.gate.path(movie.fileKey))
  expect(await offline.execute({ action: 'resume', project: A })).toMatchObject({ ok: false, retryable: false })
  writeFile(source.gate.path(movie.fileKey), payload)
  expect(offlineTotals((await list()).files).bytes).toBe(1111)
  key = 'A-2'
  await expect(run('resume')).rejects.toThrow(/变化/)
  await run('cancel')
  expect(env.db.prepare('SELECT count(*) n FROM uploads').get()?.n).toBe(0)
  corrupt = true
  await run(
    'add',
    A,
    (await list()).files.map((f) => f.key),
  )
  await finish('failed')
  expect(added).toEqual([])
  corrupt = false
  await run('resume')
  await finish()
  expect(added).toEqual([A])
})
it('核验并复用跨机副本，保护离线、跨项目引用、旧版本、断线和未核实的来源', async () => {
  interrupt = true
  await run(
    'start',
    R,
    (await list(R)).files.map((f) => f.key),
  )
  await finish('waiting', R)
  online = true
  interrupt = false
  await run('resume', R)
  await finish('done', R)
  expect(offsets).toEqual([0, REMOTE_PREVIEW_CHUNK])
  const record = env.library.byHash(hash)
  if (!record) throw new Error('missing')
  const file = env.gate.path(record.fileKey)
  const inspect = async () => (await run('inspect')).cache
  expect((await inspect())?.machines[0]?.freeable).toBe(0)
  expect(() => env.library.remove(record.id)).toThrow()
  await run('release', R)
  online = false
  expect((await inspect())?.machines[0]?.freeable).toBe(0)
  online = true
  const original = source.gate.path(movie.fileKey)
  writeFileSync(original, Buffer.alloc(payload.length))
  expect((await inspect())?.machines[0]?.freeable).toBe(0)
  writeFileSync(original, payload)
  const plan = await inspect()
  expect(plan?.machines[0]?.freeable).toBe(payload.length)
  env.library.linkProject(record.id, B, true)
  await expect(run('clean', A, [], plan?.version)).rejects.toThrow()
  expect(existsSync(file)).toBe(true)
  env.library.detach(record.id, B)
  await run('clean', A, [], plan?.version)
  expect(existsSync(file)).toBe(false)
  expect(sha256Text(readFileSync(original))).toBe(hash)
  expect(env.db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
})
it('同名旧路径不覆盖，恢复后核实扩展名，加入结果不明时不自动重发', async () => {
  source.library.update(movie.id, { name: '同名改名' })
  const path = env.gate.path(movie.fileKey)
  writeFile(path, 'previous')
  deps.add = async (project) => {
    added.push(project)
    throw new Disconnected()
  }
  const keys = (await list()).files.map((f) => f.key)
  await run('add', A, keys)
  await finish('failed')
  expect(readFileSync(path, 'utf8')).toBe('previous')
  expect(added).toEqual([])
  rmSync(path)
  await run('resume')
  await finish('failed')
  expect(env.library.byHash(hash)?.ext).toBe('.mp4')
  expect(added).toEqual([A])
  expect(offline.running(A)).toBe(false)
})

it('重新打开核实本机原件，移除后不把上次结果当作可用', async () => {
  env.library.insert(movie)
  const file = env.gate.path(movie.fileKey)
  writeFile(file, payload)
  await run(
    'start',
    A,
    (await list()).files.map((f) => f.key),
  )
  await finish()
  expect(offsets).toEqual([])
  writeFileSync(file, Buffer.alloc(payload.length))
  const changed = await list()
  expect(changed.job?.status).toBe('failed')
  expect(changed.files.find((f) => !f.machine)?.state).toBe('missing')
  rmSync(file)
  expect((await list()).job?.status).toBe('failed')
})
