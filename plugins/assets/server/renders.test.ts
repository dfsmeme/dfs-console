import { readdirSync } from 'node:fs'
import path from 'node:path'
import { MadeOrigin, PLUGIN_CALLER_HEADER, PLUGIN_PROJECT_HEADER, type StoreRenderRequest } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from './app.ts'
import { AssetNotes } from './asset-notes.ts'
import { Catalog } from './catalog.ts'
import { DerivedFiles } from './derive.ts'
import { ProjectNames } from './projects.ts'
import { storeMade, storeRender } from './renders.ts'
import { makeLibrary, storageFor, tempDir, writeFile } from './testing.ts'

const PROJECT = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
let scratch: ReturnType<typeof tempDir>
let env: ReturnType<typeof makeLibrary>
let catalog: Catalog
let output: string

function request(patch: Partial<StoreRenderRequest> = {}): StoreRenderRequest {
  return {
    file: output,
    name: 'demo_r1.mp4',
    round: 1,
    composition: 'Main',
    note: '改了开头',
    renderedAt: 1000,
    ...patch,
  }
}

function options() {
  return { gate: env.gate, ingest: env.ingest, library: env.library, briefOf: (id: string) => catalog.briefOf(id) }
}

beforeEach(() => {
  scratch = tempDir('dfs-assets-render-')
  env = makeLibrary(path.join(scratch.dir, 'storage'))
  const derived = new DerivedFiles({
    cacheDir: path.join(scratch.dir, 'cache'),
    source: (record) => env.gate.path(record.fileKey),
    settings: () => ({ previewWidth: 1920, previewBitrate: 4000 }),
  })
  catalog = new Catalog({
    library: env.library,
    derived,
    names: new ProjectNames({ hostUrl: null, token: null }),
    gate: env.gate,
  })
  output = path.join(scratch.dir, 'repo', 'remotion', 'out', 'demo_r1.mp4')
  writeFile(output, 'rendered video bytes')
})

afterEach(() => scratch.remove())

describe('storeRender', () => {
  it('copies the output in as a render of this project and round', async () => {
    const stored = await storeRender(options(), PROJECT, request())
    expect(stored.ok).toBe(true)
    if (!stored.ok) return
    expect(stored.duplicate).toBe(false)
    expect(stored.asset).toMatchObject({ name: 'demo_r1.mp4', kind: 'render', projectId: PROJECT })
    const detail = await catalog.detail(stored.asset.id)
    expect(detail?.sourcePath).toBe(output)
    expect(detail?.renders).toEqual([
      expect.objectContaining({
        projectId: PROJECT,
        round: 1,
        composition: 'Main',
        note: '改了开头',
        renderedAt: 1000,
      }),
    ])
    expect(env.library.usesOf(stored.asset.id)).toEqual([])
    expect(readdirSync(path.join(env.gate.root, 'imports'))).toEqual([])
  })

  it('records another round on the same asset when the bytes are the same', async () => {
    const first = await storeRender(options(), PROJECT, request())
    const second = await storeRender(options(), PROJECT, request({ round: 2, name: 'demo_r2.mp4', note: '' }))
    expect(second.ok && second.duplicate).toBe(true)
    if (!first.ok || !second.ok) return
    expect(second.asset.id).toBe(first.asset.id)
    expect(env.library.rendersOf(first.asset.id).map((render) => render.round)).toEqual([1, 2])
  })

  it('says why it could not store', async () => {
    expect(await storeRender(options(), PROJECT, request({ file: path.join(scratch.dir, 'none.mp4') }))).toMatchObject({
      ok: false,
      reason: 'missing',
    })
    expect(await storeRender(options(), PROJECT, request({ file: 'out/demo_r1.mp4' }))).toMatchObject({
      ok: false,
      reason: 'missing',
    })
    expect(await storeRender(options(), PROJECT, request({ fileVersion: 'replaced' }))).toMatchObject({ ok: false })
    expect(env.library.count()).toBe(0)
    const moving = { ...options(), gate: storageFor(path.join(scratch.dir, 'storage'), true) }
    expect(await storeRender(moving, PROJECT, request())).toMatchObject({ ok: false, reason: 'moving' })
  })

  it('keeps the render rows only as long as the asset', async () => {
    const stored = await storeRender(options(), PROJECT, request())
    if (!stored.ok) throw new Error(stored.error)
    env.library.remove(stored.asset.id)
    expect(env.library.rendersOf(stored.asset.id)).toEqual([])
  })
})

describe('POST /api/renders', () => {
  function appWith() {
    return createApp({
      catalog,
      library: env.library,
      derived: {} as never,
      uploads: {} as never,
      gate: env.gate,
      imports: {
        start: async () => ({ ok: false, error: '' }),
        current: () => null,
        cancel: () => {},
        markSeen: () => false,
      },
      settings: { current: () => ({ previewWidth: 1920, previewBitrate: 4000 }) },
      hosted: true,
      storeRender: (projectId, body) => storeRender(options(), projectId, body),
    })
  }

  it('only takes calls from other plugins, for the calling project', async () => {
    const app = appWith()
    const init = { method: 'POST', body: JSON.stringify(request()), headers: { 'content-type': 'application/json' } }
    expect((await app.request('/api/renders', init)).status).toBe(403)
    const res = await app.request('/api/renders', {
      ...init,
      headers: { ...init.headers, [PLUGIN_CALLER_HEADER]: 'editor', [PLUGIN_PROJECT_HEADER]: PROJECT },
    })
    expect(await res.json()).toMatchObject({ ok: true, asset: { kind: 'render', projectId: PROJECT } })
  })

  it('answers 200 with the reason when the body is wrong', async () => {
    const res = await appWith().request('/api/renders', {
      method: 'POST',
      body: JSON.stringify({ file: output }),
      headers: { [PLUGIN_CALLER_HEADER]: 'editor', [PLUGIN_PROJECT_HEADER]: PROJECT },
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: false, reason: 'failed' })
  })
})

describe('storeMade', () => {
  const made: MadeOrigin = {
    platform: 'fal',
    model: 'some/model',
    kind: 'aroll',
    prompt: '自然地说话',
    seconds: 4,
    inputs: [{ role: 'photo', assetId: 'ast_01JBQ7Z8J3X6V2M4N5P6Q7R8S9' as never, hash: 'a'.repeat(64) }],
    madeAt: 1000,
  }

  it('存成这个项目的素材，不当实拍也不当成片，记下来处，内容重复时不改原来的', async () => {
    const origins = new AssetNotes(path.join(scratch.dir, 'made'), MadeOrigin)
    const store = (patch: Partial<MadeOrigin> = {}) =>
      storeMade({ ...options(), origins }, PROJECT, { file: output, name: '夜景.mp4', made: { ...made, ...patch } })
    const stored = await store()
    if (!stored.ok) throw new Error(stored.error)
    expect(stored.asset).toMatchObject({ name: '夜景.mp4', kind: 'other', projectId: PROJECT })
    expect((await catalog.detail(stored.asset.id))?.renders).toEqual([])
    expect(await origins.read(stored.asset.id)).toEqual(made)
    expect(await store({ prompt: '另一次' })).toMatchObject({ ok: true, duplicate: true })
    expect(await origins.read(stored.asset.id)).toEqual(made)
  })

  it('接口只收插件调用，格式不对的不存', async () => {
    const seen: string[] = []
    const app = createApp({
      library: env.library,
      catalog,
      storeMade: async (projectId: string) => {
        seen.push(projectId)
        return { ok: false, reason: 'moving', error: 'moving' }
      },
    } as unknown as Parameters<typeof createApp>[0])
    const post = (headers: Record<string, string>, body: unknown) =>
      app.request('/api/made', { method: 'POST', headers, body: JSON.stringify(body) })
    const plugin = { [PLUGIN_CALLER_HEADER]: 'storyboard', [PLUGIN_PROJECT_HEADER]: PROJECT }
    const body = { file: output, name: '夜景.mp4', made }
    expect((await post({}, body)).status).toBe(403)
    expect((await post(plugin, { ...body, made: { ...made, kind: 'other' } })).status).toBe(400)
    expect(await (await post(plugin, body)).json()).toMatchObject({ ok: false, reason: 'moving' })
    expect(seen).toEqual([PROJECT])
  })
})
