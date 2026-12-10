import { chmodSync, existsSync } from 'node:fs'
import path from 'node:path'
import { PROJECT_DELETE_HEADER, type ProjectDeleteRequest } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ImportJob } from '../shared/api.ts'
import { createApp } from './app.ts'
import { Catalog } from './catalog.ts'
import { DerivedFiles } from './derive.ts'
import { assetsProjectDelete, MOVING_BLOCKED } from './project-delete.ts'
import { ProjectNames } from './projects.ts'
import { chunks, makeLibrary, storageFor, tempDir, writeFile } from './testing.ts'
import { Uploads } from './uploads.ts'

const DOOMED = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
const OTHER = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAW'

let scratch: ReturnType<typeof tempDir>
let env: ReturnType<typeof makeLibrary>
let uploads: Uploads
let derived: DerivedFiles
let names: ProjectNames
let job: ImportJob | null

beforeEach(() => {
  scratch = tempDir()
  env = makeLibrary(path.join(scratch.dir, 'storage'))
  uploads = new Uploads({ db: env.db, gate: env.gate, ingest: env.ingest })
  derived = new DerivedFiles({
    cacheDir: path.join(scratch.dir, 'cache'),
    source: (record) => env.gate.path(record.fileKey),
    settings: () => ({ previewWidth: 1920, previewBitrate: 4000 }),
  })
  names = new ProjectNames({
    hostUrl: 'http://console',
    token: 'token',
    fetch: async () => new Response(JSON.stringify({ projects: [{ id: OTHER, name: '011_other', title: '另一条' }] })),
  })
  job = null
})

afterEach(() => {
  scratch.remove()
})

async function upload(name: string, content: string, projectId: string | null) {
  const created = await uploads.create({ name, size: content.length, projectId } as never)
  if (!created.ok) throw new Error(created.error)
  const result = await uploads.append(created.session.id, 0, chunks(content))
  if (!result.ok) throw new Error(result.error)
  const id = result.session.assetId
  if (!id) throw new Error('没传成')
  return id
}

function run(action: ProjectDeleteRequest['action']) {
  return assetsProjectDelete(
    { library: env.library, derived, gate: env.gate, names, uploads, importing: () => job },
    { projectId: DOOMED as ProjectDeleteRequest['projectId'], action },
  )
}

describe('删除工程时素材这边', () => {
  it('列出只给这个工程用的素材几个多大，别的工程还在用的写进留着、能看被谁用着', async () => {
    const solo = await upload('solo.mov', 'aaaaa', DOOMED)
    const shared = await upload('shared.mov', 'bbbbbbb', DOOMED)
    const library = await upload('library.png', 'ccc', null)
    await upload('twice.mov', 'ddd', OTHER)
    await upload('twice-again.mov', 'ddd', DOOMED)
    env.library.replaceRefs(OTHER, [{ assetId: shared, path: 'public/shared.mov' }])
    env.library.replaceRefs(DOOMED, [
      { assetId: solo, path: 'public/solo.mov' },
      { assetId: library, path: 'public/library.png' },
    ])

    const report = await run('check')
    expect(report.blocked).toBeNull()
    expect(report.deletes).toEqual([
      {
        text: '素材 1 个，5 B',
        items: ['solo.mov · 5 B'],
      },
    ])
    expect(report.keeps).toEqual([
      {
        text: '素材 2 个，其他工程仍在使用',
        items: ['shared.mov · 另一条 正在使用', 'twice.mov · 另一条 也上传过'],
      },
    ])
    expect(env.library.get(solo)).toBeDefined()
  })

  it('删掉只给它用的素材和文件，留着的去掉这个工程的引用和来历', async () => {
    const solo = await upload('solo.mov', 'aaaaa', DOOMED)
    const shared = await upload('shared.mov', 'bbbbbbb', DOOMED)
    const library = await upload('library.png', 'ccc', null)
    env.library.linkProject(library, DOOMED)
    env.library.replaceRefs(OTHER, [{ assetId: shared, path: 'public/shared.mov' }])
    env.library.replaceRefs(DOOMED, [{ assetId: solo, path: 'public/solo.mov' }])
    const soloFile = env.gate.path((env.library.get(solo) as { fileKey: string }).fileKey)
    const thumbnail = derived.thumbnailFile(env.library.get(solo) as never)
    writeFile(thumbnail, 'jpg')
    expect(existsSync(soloFile)).toBe(true)

    const report = await run('apply')
    expect(report.failures).toEqual([])
    expect(env.library.get(solo)).toBeUndefined()
    expect(existsSync(soloFile)).toBe(false)
    expect(existsSync(thumbnail)).toBe(false)
    expect(env.library.get(shared)).toMatchObject({ projectId: null })
    expect(env.library.projectsOf(shared)).toEqual([])
    expect(env.library.usesOf(shared)).toEqual([{ projectId: OTHER, path: 'public/shared.mov' }])
    expect(env.library.get(library)).toBeDefined()
    expect(env.library.projectsOf(library)).toEqual([])
    expect(env.library.refsOfProject(DOOMED)).toEqual([])
    expect(env.library.projectCounts().map((entry) => entry.projectId)).not.toContain(DOOMED)
  })

  it.skipIf(process.getuid?.() === 0)('原文件删不掉时写明在哪，记录和这个工程的来历留着，重试时接着删', async () => {
    const solo = await upload('solo.mov', 'aaaaa', DOOMED)
    const soloFile = env.gate.path((env.library.get(solo) as { fileKey: string }).fileKey)
    const dir = path.dirname(soloFile)
    chmodSync(dir, 0o555)
    try {
      const report = await run('apply')
      expect(report.failures).toEqual([{ text: '素材「solo.mov」删除失败（没有权限）', path: soloFile }])
      expect(env.library.projectDeletion(DOOMED).remove.map((record) => record.id)).toEqual([solo])
    } finally {
      chmodSync(dir, 0o755)
    }
    expect((await run('apply')).failures).toEqual([])
    expect(env.library.get(solo)).toBeUndefined()
    expect(existsSync(soloFile)).toBe(false)
  })

  it('没传完的上传一起删掉，不单列', async () => {
    const created = await uploads.create({ name: 'half.mov', size: 10, projectId: DOOMED } as never)
    if (!created.ok) throw new Error(created.error)
    await uploads.append(created.session.id, 0, chunks('hal'))
    const report = await run('check')
    expect(report.deletes).toEqual([])
    await run('apply')
    expect(await uploads.ofProject(DOOMED)).toEqual([])
  })

  it('存储在换目录、正往这个工程导入时不删', async () => {
    await upload('solo.mov', 'aaaaa', DOOMED)
    job = { projectId: DOOMED, state: 'importing' } as ImportJob
    expect((await run('apply')).blocked).toBe('正在向这个工程导入素材，需等待导入完成或先取消')
    expect(env.library.projectDeletion(DOOMED).remove).toHaveLength(1)
    job = null
    const moving = await assetsProjectDelete(
      {
        library: env.library,
        derived,
        gate: storageFor(path.join(scratch.dir, 'storage'), true),
        names,
        uploads,
        importing: () => null,
      },
      { projectId: DOOMED as ProjectDeleteRequest['projectId'], action: 'apply' },
    )
    expect(moving.blocked).toBe(MOVING_BLOCKED())
    expect(env.library.projectDeletion(DOOMED).remove).toHaveLength(1)
  })

  it('只认工作台直接来的请求', async () => {
    const app = createApp({
      catalog: new Catalog({ library: env.library, derived, names, gate: env.gate }),
      library: env.library,
      derived,
      uploads,
      gate: env.gate,
      imports: {
        start: async () => ({ ok: false, error: '' }),
        current: () => null,
        cancel: () => {},
        markSeen: () => false,
      },
      settings: { current: () => ({ previewWidth: 1920, previewBitrate: 4000 }) },
      hosted: true,
      deleteProject: (request) =>
        assetsProjectDelete(
          { library: env.library, derived, gate: env.gate, names, uploads, importing: () => null },
          request,
        ),
    })
    const body = JSON.stringify({ projectId: DOOMED, action: 'check' })
    const headers = { 'content-type': 'application/json' }
    expect((await app.request('/api/project-delete', { method: 'POST', headers, body })).status).toBe(403)
    const res = await app.request('/api/project-delete', {
      method: 'POST',
      headers: { ...headers, [PROJECT_DELETE_HEADER]: '1' },
      body,
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ blocked: null, deletes: [], keeps: [], failures: [] })
  })
})
