import { statSync } from 'node:fs'
import path from 'node:path'
import {
  ASSET_API,
  type AssetCard,
  type AssetCardResponse,
  AssetContent,
  PLUGIN_DEVICE_HEADER,
  type ProjectAssetOptions,
} from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  AssetList,
  BrowseResponse,
  CreateUploadBatchResponse,
  ServerEvent,
  UploadBatchesResponse,
  UploadSession,
} from '../shared/api.ts'
import { createApp } from './app.ts'
import { Catalog } from './catalog.ts'
import { DerivedFiles } from './derive.ts'
import { sha256Text } from './hash.ts'
import { ProjectNames } from './projects.ts'
import { chunks, makeLibrary, tempDir, videoRecord, writeFile } from './testing.ts'
import { Uploads } from './uploads.ts'

const PROJECT = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
let scratch: ReturnType<typeof tempDir>
let env: ReturnType<typeof makeLibrary>
let app: ReturnType<typeof createApp>
let uploads: Uploads
const started: [string, string | null, boolean][] = []
const seenIds: string[] = []
const hostCalls: { projectId: string | null; pluginId: string; path: string; body: unknown }[] = []
const published: ServerEvent[] = []
let pullAnswer: unknown = { ok: true, path: 'resources/rec/r01.mov', added: false, pulled: true }
let removeAnswer: unknown = null
let removedProjects = 0

beforeEach(() => {
  scratch = tempDir()
  env = makeLibrary(path.join(scratch.dir, 'storage'))
  uploads = new Uploads({ db: env.db, gate: env.gate, ingest: env.ingest })
  const derived = new DerivedFiles({
    cacheDir: path.join(scratch.dir, 'cache'),
    source: (record) => env.gate.path(record.fileKey),
    settings: () => ({ previewWidth: 1920, previewBitrate: 4000 }),
  })
  const names = new ProjectNames({ hostUrl: null, token: null })
  app = createApp({
    catalog: new Catalog({ library: env.library, derived, names, gate: env.gate }),
    library: env.library,
    derived,
    uploads,
    gate: env.gate,
    imports: {
      start: async (dir, projectId, options) => {
        started.push([dir, projectId, options.confirmed])
        return { ok: false, error: 'test' }
      },
      current: () => null,
      cancel: () => {},
      markSeen: (id) => {
        seenIds.push(id)
        return id === 'imp_done'
      },
    },
    settings: { current: () => ({ previewWidth: 1920, previewBitrate: 4000 }), replace: (raw) => raw as never },
    hosted: true,
    host: {
      callPlugin: async (projectId, pluginId, path, init) => {
        hostCalls.push({ projectId, pluginId, path, body: init?.body ? JSON.parse(String(init.body)) : null })
        if (path === 'api/project-assets/places')
          return new Response(
            JSON.stringify({
              places: [{ engine: 'hyperframes', dir: 'hyperframe1', folder: 'hyperframe1/assets' }],
              current: 'hyperframe1',
              taken: ['hyperframe1/assets/r01.mov'],
              device: statSync(scratch.dir).dev,
            }),
          )
        if (path.endsWith('/remove')) return new Response(JSON.stringify(removeAnswer))
        if (path.endsWith('?wait=1')) return new Response(JSON.stringify(pullAnswer))
        return new Response(JSON.stringify({ ok: true, path: 'resources/rec/r01.mov', added: true, pulled: false }))
      },
    },
    publish: (event) => {
      published.push(event)
    },
    onProjectRemoved: () => {
      removedProjects += 1
    },
    home: scratch.dir,
  })
})

afterEach(() => {
  scratch.remove()
})

function json(method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
  return app.request(url, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

async function createUpload(name: string, text: string, projectId: string | null = null, size = text.length) {
  const bytes = Buffer.from(text)
  const body = {
    target: { kind: 'library', projectId },
    projectId,
    folder: null,
    backend: 'browser',
    items: [{ name, size, head: bytes.toString('base64'), tail: bytes.toString('base64') }],
  }
  const created = (await (await json('POST', '/api/upload-batches', body)).json()) as CreateUploadBatchResponse
  if (!created.ok) throw new Error(created.error)
  return { batchId: created.batch.id, session: created.items[0] as UploadSession }
}

it('新建项目按页选目录和文件，远端上传设备不能列库或关联', async () => {
  const headers = { [PLUGIN_DEVICE_HEADER]: `peer:host1~${PROJECT}~1:browser` }
  const list = `/${ASSET_API.projectOptions}`
  expect((await json('GET', list, undefined, headers)).status).toBe(403)
  expect((await json('POST', `/${ASSET_API.associate}`, { projectId: PROJECT, ids: [] }, headers)).status).toBe(403)
  for (let i = 0; i < 40; i++)
    env.library.insert(videoRecord('take.mov', PROJECT), {
      source: 'src_test',
      root: '/photos',
      path: `Test/A/${i}.mov`,
    })
  const first = (await (await json('GET', list)).json()) as ProjectAssetOptions
  expect(first.choices).toHaveLength(40)
  expect(first.choices[1]).toMatchObject({ folder: 'Test/A', count: 40, follow: false })
  expect(first.more).toBe(true)
  const last = (await (await json('GET', `${list}?offset=40`)).json()) as ProjectAssetOptions
  expect(last.more).toBe(false)
  expect(new Set([...first.choices, ...last.choices].slice(2).map((item) => 'id' in item && item.id)).size).toBe(40)
  expect(env.library.refsOfProject(PROJECT)).toEqual([])
})

it('单件取消同时核对原批次和条目范围，旧路径和越权请求不能删除', async () => {
  const device = `peer:host1~${PROJECT}~1:browser`
  const create = async (source: string) => {
    const result = await uploads.createBatch(
      {
        target: { kind: 'library', projectId: PROJECT },
        projectId: PROJECT,
        folder: null,
        backend: 'browser',
        items: [{ name: 'a.wav', size: 8 }],
      },
      source,
    )
    if (!result.ok) throw new Error(result.error)
    return { batch: result.batch.id, id: result.items[0]?.id as string }
  }
  const first = await create(device)
  const next = await create(device)
  expect(next.id).toBe(first.id)
  const remove = (batch: string, id: string, source = device) =>
    json('DELETE', `/api/upload-batches/${batch}/items/${id}`, undefined, { [PLUGIN_DEVICE_HEADER]: source })
  for (const source of [
    device.replace('host1', 'host2'),
    device.replace(PROJECT, 'prj_other'),
    device.replace('~1:', '~2:'),
  ]) {
    const other = await create(source)
    expect((await remove(next.batch, next.id, source)).status).toBe(404)
    expect((await remove(other.batch, next.id)).status).toBe(404)
    expect((await remove(next.batch, other.id)).status).toBe(404)
    expect(await uploads.session(other.id)).not.toBeNull()
  }
  expect((await json('DELETE', `/api/uploads/${first.id}`)).status).toBe(404)
  expect(
    (
      await json('DELETE', `/api/uploads/${first.id}?batch=${next.batch}`, undefined, {
        [PLUGIN_DEVICE_HEADER]: device,
      })
    ).status,
  ).toBe(404)
  expect(await (await remove(first.batch, first.id)).json()).toEqual({ ok: true, cancelled: false })
  expect(await uploads.session(next.id)).toMatchObject({ batchId: next.batch })
  expect(await (await remove(next.batch, next.id)).json()).toEqual({ ok: true, cancelled: true })
  expect(await uploads.session(next.id)).toBeNull()
})

async function uploadOne(name: string) {
  const created = await createUpload(name, 'hello', PROJECT)
  await uploads.append(created.session.id, 0, chunks('hello'))
  const list = (await (await app.request('/api/assets')).json()) as AssetList
  return list.assets.find((asset) => asset.name === name)?.id ?? ''
}

const FROM_EDITOR = { 'x-dfs-caller-plugin': 'editor', 'x-dfs-project-id': PROJECT }

describe('素材的接口', () => {
  it('传一个文件以后列表里有它，能改名、能删', async () => {
    const created = await createUpload('r01.mov', 'hello', PROJECT)
    await uploads.append(created.session.id, 0, chunks('hello'))
    const list = (await (await app.request(`/api/assets?project=${PROJECT}&current=${PROJECT}`)).json()) as AssetList
    expect(list.assets.map((asset) => asset.name)).toEqual(['r01.mov'])
    const id = list.assets[0]?.id ?? ''
    expect(list.assets[0]).not.toHaveProperty('hash')
    expect(await (await app.request(`/api/assets/${id}`)).json()).toMatchObject({
      version: list.version,
      asset: { id, hash: sha256Text('hello') },
    })
    expect((await (await app.request('/api/assets?kind=audio')).json()) as AssetList).toMatchObject({ total: 0 })
    const second = await createUpload('R00.mov', 'second')
    await uploads.append(second.session.id, 0, chunks('second'))
    const names = async (query: string) =>
      ((await (await app.request(`/api/assets?${query}`)).json()) as AssetList).assets.map((asset) => asset.name)
    expect(await names('sort=name')).toEqual(['R00.mov', 'r01.mov'])
    expect(await names('sort=name&order=desc')).toEqual(['r01.mov', 'R00.mov'])
    expect(await names('sort=color&order=up')).toEqual(await names(''))
    expect(await (await json('PATCH', `/api/assets/${id}`, { name: '第一段' })).json()).toMatchObject({
      ok: true,
      asset: { name: '第一段' },
    })
    expect(await (await app.request(`/api/assets/${id}`)).json()).toMatchObject({ asset: { id, name: '第一段' } })
    expect(await (await json('DELETE', `/api/assets/${id}`)).json()).toEqual({ ok: true })
    expect(await (await app.request(`/api/assets/${id}`)).json()).toMatchObject({ asset: null })
  })

  it('项目内容：只列这个项目的，改名后跟着变；在库里还在就找得到，引用卡片带编号', async () => {
    const id = await uploadOne('河岸环境声.wav')
    const other = await createUpload('别处.mov', 'other')
    await uploads.append(other.session.id, 0, chunks('other'))
    const ask = async (body: object) => (await json('POST', '/api/items', body)).json()
    const find = { action: 'find', query: '', kind: null, limit: 50 }
    expect(await ask({ ...find, projectId: PROJECT })).toMatchObject({
      kinds: [{ id: 'asset', total: 1, count: 1 }],
      items: [{ kind: 'asset', id, name: '河岸环境声.wav' }],
    })
    await json('PATCH', `/api/assets/${id}`, { name: '桥上的风' })
    const refs = [
      { kind: 'asset', id },
      { kind: 'asset', id: 'ast_01ARYZ6S41TSV4RRFFQ69G5FAV' },
    ]
    expect(await ask({ action: 'resolve', projectId: 'prj_other', refs })).toMatchObject({
      items: [{ id, name: '桥上的风' }],
    })
    expect(await ask({ action: 'cite', projectId: PROJECT, ref: refs[0] })).toMatchObject({
      card: { handoff: `asset-${id}` },
    })
    expect(await ask({ action: 'cite', projectId: PROJECT, ref: refs[1] })).toEqual({ card: null })
  })

  it('没传完的按批列出来，能取消', async () => {
    const created = await createUpload('big.mov', 'big', null, 100)
    const listed = (await (await app.request('/api/upload-batches')).json()) as UploadBatchesResponse
    expect(listed.batches.map((batch) => batch.id)).toEqual([created.batchId])
    await json('POST', `/api/upload-batches/${created.batchId}/cancel`)
    expect(((await (await app.request('/api/upload-batches')).json()) as UploadBatchesResponse).batches).toEqual([])
  })

  it('预扫本机目录只返回相对路径、大小和忽略原因', async () => {
    writeFile(path.join(scratch.dir, 'res', 'rec', 'a.mov'), 'x')
    writeFile(path.join(scratch.dir, 'res', 'b.wav'), 'x')
    writeFile(path.join(scratch.dir, 'res', 'c.txt'), 'x')
    const result = (await (await app.request('/api/browse?path=~/res')).json()) as BrowseResponse
    expect(result).toMatchObject({
      ok: true,
      dir: path.join(scratch.dir, 'res'),
      files: [
        { rel: 'b.wav', size: 1 },
        { rel: 'rec/a.mov', size: 1 },
      ],
      more: false,
    })
    expect(result.ok && result.skipped.map((entry) => entry.path)).toEqual(['c.txt'])
    expect(await (await app.request('/api/browse?path=relative')).json()).toEqual({
      ok: false,
      error: '需填写绝对路径（以 / 或 ~ 开头）',
    })
  })

  it('开始导入时 ~ 展开、项目 ID 不对的不带', async () => {
    await json('POST', '/api/imports', { dir: '~/res', projectId: 'nope' })
    expect(started.at(-1)).toEqual([path.join(scratch.dir, 'res'), null, false])
    await json('POST', '/api/imports', { dir: '/abs', projectId: null, confirmed: true })
    expect(started.at(-1)).toEqual(['/abs', null, true])
  })

  it('看过导入结果：按 ID 记，没给 ID 的不记', async () => {
    expect(await (await json('POST', '/api/imports/current/seen', { id: 'imp_done' })).json()).toEqual({ ok: true })
    expect(await (await json('POST', '/api/imports/current/seen', { id: 'imp_old' })).json()).toEqual({ ok: false })
    expect(await (await json('POST', '/api/imports/current/seen', {})).json()).toEqual({ ok: false })
    expect(seenIds.slice(-2)).toEqual(['imp_done', 'imp_old'])
  })

  it('收工作台推来的存储配置：换目录时停下写入', async () => {
    const config = { kind: 'local', dir: path.join(scratch.dir, 'next'), prefix: 'assets/' }
    expect(await (await json('PUT', '/api/storage', { config, moving: true })).json()).toEqual({
      ok: true,
      moving: true,
    })
    expect(env.gate.moving).toBe(true)
    expect(env.gate.root).toBe(`${config.dir}/assets/`)
    expect((await json('PUT', '/api/storage', { config: { ...config, kind: 's3' }, moving: false })).status).toBe(400)
    expect((await json('PUT', '/api/storage', { moving: false })).status).toBe(400)
  })
})

describe('家目录', () => {
  it('页面按它把家目录下的路径写成 ~/', async () => {
    expect(await (await app.request('/api/home')).json()).toEqual({ home: scratch.dir })
  })
})

describe('和项目打交道', () => {
  it('剪辑经工作台整份登记引用；浏览器直接调不行', async () => {
    const id = await uploadOne('r01.mov')
    const refs = { refs: [{ assetId: id, path: 'resources/rec/r01.mov' }] }
    expect((await json('PUT', '/api/refs', refs)).status).toBe(403)
    expect((await json('PUT', '/api/refs', refs, { 'x-dfs-caller-plugin': 'editor' })).status).toBe(403)
    expect((await json('PUT', '/api/refs', { refs: [{ assetId: id, path: '../x' }] }, FROM_EDITOR)).status).toBe(400)
    const answer = await (await json('PUT', '/api/refs', refs, FROM_EDITOR)).json()
    expect(answer).toMatchObject({ ok: true, assets: { [id]: { id, name: 'r01.mov', ext: '.mov' } } })
    expect(await (await app.request(`/api/refs?project=${PROJECT}`)).json()).toMatchObject({
      version: { revision: expect.any(Number) },
      refs: refs.refs,
    })
    expect(await (await json('DELETE', `/api/assets/${id}`)).json()).toMatchObject({ ok: false })
  })

  it('给别的插件素材的本机路径，浏览器拿不到', async () => {
    const id = await uploadOne('r01.mov')
    expect((await app.request(`/api/assets/${id}/words`)).status).toBe(403)
    expect(await (await app.request(`/api/assets/${id}/words`, { headers: FROM_EDITOR })).json()).toEqual([])
    expect((await app.request(`/api/assets/${id}/content`)).status).toBe(403)
    const content = await (await app.request(`/api/assets/${id}/content`, { headers: FROM_EDITOR })).json()
    expect(content).toMatchObject({ asset: { id }, localPath: expect.stringContaining(scratch.dir) })
    const url = `/${ASSET_API.contentByHash(AssetContent.parse(content).asset?.hash ?? '')}`
    expect((await app.request(url)).status).toBe(403)
    expect(await (await app.request(url, { headers: FROM_EDITOR })).json()).toEqual(content)
  })

  it('按 ID 一次查几个素材的摘要，没有的是 null', async () => {
    const id = await uploadOne('r01.mov')
    const gone = 'ast_01ARYZ6S41TSV4RRFFQ69G5FAV'
    const answer = await (await json('POST', '/api/assets/briefs', { ids: [id, gone, id] })).json()
    expect(answer).toEqual({ assets: { [id]: expect.objectContaining({ id, name: 'r01.mov' }), [gone]: null } })
    expect((await json('POST', '/api/assets/briefs', { ids: 'x' })).status).toBe(400)
    expect((await json('POST', '/api/assets/briefs', { ids: Array(501).fill(id) })).status).toBe(400)
  })

  it('素材的交接卡片：清单里的路径按项目写，按要的语言写，没有的是 null', async () => {
    const id = await uploadOne('r01.mov')
    await json('PUT', '/api/refs', { refs: [{ assetId: id, path: 'resources/rec/r01.mov' }] }, FROM_EDITOR)
    const card = async (query: string) =>
      ((await (await app.request(`/api/assets/${id}/card${query}`)).json()) as AssetCardResponse).card as AssetCard
    const here = await card(`?project=${PROJECT}&lang=zh`)
    expect(here).toMatchObject({ title: '素材 · r01.mov', handoff: `asset-${id}` })
    expect(here.text).toContain('resources/rec/r01.mov')
    const paths = async (query: string, headers = {}) =>
      ((await (await app.request(`/api/assets/${id}/card${query}`, { headers })).json()) as AssetCardResponse).paths
    expect(await paths(`?project=${PROJECT}`)).toEqual(['resources/rec/r01.mov'])
    expect(await paths(`?project=${PROJECT}`, { [PLUGIN_DEVICE_HEADER]: 'dev_1' })).toBeUndefined()
    expect(await paths('?project=remote~peer_a~x')).toBeUndefined()
    expect((await card('?lang=en')).text).toContain('not added to this project yet')
    expect(
      ((await (await app.request('/api/assets/ast_01ARYZ6S41TSV4RRFFQ69G5FAV/card')).json()) as AssetCardResponse).card,
    ).toBeNull()
  })

  it('工作台说项目移除了，去掉它的引用', async () => {
    const id = await uploadOne('r01.mov')
    await json('PUT', '/api/refs', { refs: [{ assetId: id, path: 'resources/rec/r01.mov' }] }, FROM_EDITOR)
    expect((await json('POST', '/api/host-events', { type: 'project-removed', projectId: 'x' })).status).toBe(400)
    expect(
      await (await json('POST', '/api/host-events', { type: 'project-removed', projectId: PROJECT })).json(),
    ).toEqual({ ok: true })
    expect(env.library.usesOf(id)).toEqual([])
    expect(removedProjects).toBeGreaterThan(0)
  })

  it('加到当前项目：转给这个项目的剪辑写素材清单', async () => {
    const id = await uploadOne('r01.mov')
    const answer = await (
      await json('POST', `/api/assets/${id}/add-to-project`, { projectId: PROJECT, path: 'resources/rec/a.mov' })
    ).json()
    expect(answer).toEqual({ ok: true, path: 'resources/rec/r01.mov', added: true, pulled: false })
    expect(hostCalls.find((call) => call.path === 'api/project-assets')).toEqual({
      projectId: PROJECT,
      pluginId: 'editor',
      path: 'api/project-assets',
      body: { assetId: id, path: 'resources/rec/a.mov' },
    })
    expect(await (await json('POST', `/api/assets/${id}/add-to-project`, {})).json()).toEqual({
      ok: false,
      error: '要给项目',
    })
  })

  it('加到当前项目时同名的已经在了：把替换还是另存的选择转给剪辑，别的值不转', async () => {
    const id = await uploadOne('r01.mov')
    for (const conflict of ['replace', 'rename', 'overwrite']) {
      await json('POST', `/api/assets/${id}/add-to-project`, {
        projectId: PROJECT,
        path: 'references/r01.mov',
        conflict,
      })
    }
    expect(
      hostCalls
        .filter(
          (call) =>
            call.path === 'api/project-assets' &&
            (call.body as { path?: string } | null)?.path === 'references/r01.mov',
        )
        .map((call) => call.body),
    ).toEqual([
      { assetId: id, path: 'references/r01.mov', conflict: 'replace' },
      { assetId: id, path: 'references/r01.mov', conflict: 'rename' },
      { assetId: id, path: 'references/r01.mov' },
    ])
  })

  it('移出项目：转给这个项目的剪辑，没给路径不转', async () => {
    const id = await uploadOne('r01.mov')
    removeAnswer = { ok: true, path: 'references/r01.mov', file: 'kept' }
    const ask = async (body: unknown) => (await json('POST', `/api/assets/${id}/remove-from-project`, body)).json()
    expect(await ask({ projectId: PROJECT, path: 'references/r01.mov' })).toEqual(removeAnswer)
    expect(hostCalls.at(-1)).toEqual({
      projectId: PROJECT,
      pluginId: 'editor',
      path: 'api/project-assets/remove',
      body: { assetId: id, path: 'references/r01.mov' },
    })
    const asked = hostCalls.length
    expect(await ask({ projectId: PROJECT })).toMatchObject({ ok: false })
    expect(hostCalls).toHaveLength(asked)
  })

  it('加到当前项目前问剪辑这个项目放素材的地方和清单里已有的路径', async () => {
    expect(await (await app.request(`/api/asset-places?project=${PROJECT}`)).json()).toEqual({
      places: [{ engine: 'hyperframes', dir: 'hyperframe1', folder: 'hyperframe1/assets' }],
      current: 'hyperframe1',
      taken: ['hyperframe1/assets/r01.mov'],
      device: statSync(scratch.dir).dev,
      error: null,
      sameDisk: true,
    })
    expect((await app.request('/api/asset-places')).status).toBe(400)
  })

  it('加到当前项目时还没拉下来：接着等剪辑拉完，结果推给页面（拉下来了，或拉不下来的原因）', async () => {
    const id = await uploadOne('r02.mov')
    published.length = 0
    pullAnswer = { ok: true, path: 'resources/rec/r01.mov', added: false, pulled: true }
    await json('POST', `/api/assets/${id}/add-to-project`, { projectId: PROJECT })
    await vi.waitFor(() => expect(published.some((event) => event.type === 'pull' && event.assetId === id)).toBe(true))
    expect(
      hostCalls.filter((call) => call.path === 'api/project-assets?wait=1').map((call) => call.body),
    ).toContainEqual({ assetId: id, path: 'resources/rec/r01.mov' })
    expect(published.filter((event) => event.type === 'pull' && event.assetId === id)).toEqual([
      {
        type: 'pull',
        projectId: PROJECT,
        assetId: id,
        path: 'resources/rec/r01.mov',
        pulled: true,
        method: null,
        error: null,
      },
    ])
    published.length = 0
    pullAnswer = { ok: false, error: '已经写进素材清单（resources/rec/r01.mov），但文件还没拉下来：哈希对不上' }
    await json('POST', `/api/assets/${id}/add-to-project`, { projectId: PROJECT })
    await vi.waitFor(() => expect(published.some((event) => event.type === 'pull' && event.assetId === id)).toBe(true))
    expect(published.find((event) => event.type === 'pull' && event.assetId === id)).toMatchObject({
      pulled: false,
      error: '已经写进素材清单（resources/rec/r01.mov），但文件还没拉下来：哈希对不上',
    })
  })
})
