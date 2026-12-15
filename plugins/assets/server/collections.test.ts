import { chmodSync, existsSync } from 'node:fs'
import path from 'node:path'
import { newAssetId, type UnansweredUses } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AssetItemUse } from '../shared/api.ts'
import { Catalog } from './catalog.ts'
import { DerivedFiles } from './derive.ts'
import type { AssetRecord } from './library.ts'
import { ProjectNames } from './projects.ts'
import { makeLibrary, tempDir, videoInfo, writeFile } from './testing.ts'

const A = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
const B = 'prj_01BX5ZZKBKACTAV9WEVGEMMVRZ'
const SHOTLIST: UnansweredUses = { plugin: 'shotlist', name: { zh: '镜头表', en: 'Shot list' }, reason: 'failed' }

let scratch: ReturnType<typeof tempDir>
let env: ReturnType<typeof makeLibrary>
let catalog: Catalog
let used: string[]
let unanswered: UnansweredUses[]
let count = 0

function add(name: string, patch: Partial<AssetRecord> = {}) {
  count += 1
  const hash = count.toString(16).padStart(64, '0')
  const record: AssetRecord = {
    id: newAssetId(1000 + count),
    hash,
    name,
    kind: 'screen',
    guessedKind: 'screen',
    fileKey: `files/${hash.slice(-2)}/${hash}.mov`,
    ext: '.mov',
    mimeType: 'video/quicktime',
    media: 'video',
    size: 10,
    duration: 2,
    width: 320,
    height: 180,
    info: videoInfo,
    projectId: A,
    sourcePath: null,
    folderPath: null,
    uploadedAt: 1000 + count,
    updatedAt: 1000 + count,
    ...patch,
  }
  env.library.insert(record)
  return record
}

function useOf(assetId: string): AssetItemUse {
  return {
    assetId,
    projectId: B,
    projectName: null,
    projectDir: null,
    plugin: 'storyboard',
    kind: 'panel',
    kindName: { zh: '分镜', en: 'Panel' },
    itemId: 'P01',
    code: 'P01',
    name: '开场',
  }
}

beforeEach(() => {
  scratch = tempDir()
  env = makeLibrary(path.join(scratch.dir, 'storage'))
  used = []
  unanswered = []
  catalog = new Catalog({
    library: env.library,
    derived: new DerivedFiles({
      cacheDir: path.join(scratch.dir, 'cache'),
      source: (record) => env.gate.path(record.fileKey),
      settings: () => ({ previewWidth: 1920, previewBitrate: 4000 }),
    }),
    names: new ProjectNames({ hostUrl: null, token: null }),
    gate: env.gate,
    uses: {
      used: async () => ({ ids: new Set(used), unanswered }),
      view: async (ids) => ({
        uses: ids.filter((id) => used.includes(id)).map(useOf),
        unanswered,
        projectNamesKnown: true,
      }),
    },
  })
})

afterEach(() => scratch.remove())

const namesOf = async (filter: Parameters<Catalog['list']>[0]) =>
  (await catalog.list({ order: { sort: 'name', order: 'asc' }, ...filter }, null)).assets.map((asset) => asset.name)

function create(name: string) {
  const answer = env.library.collections.create(name)
  if (!answer.ok || !answer.id) throw new Error('没建成')
  return answer.id
}

describe('收藏和合集', () => {
  it('一个素材能在几个合集里；删合集留着素材，删素材从合集里去掉', async () => {
    const [a, b, c] = [add('a'), add('b'), add('c')]
    const city = create('城市')
    const logo = create('标志')
    env.library.collections.assign({ ids: [a.id, b.id], add: [city, logo], remove: [], create: null })
    env.library.collections.favorite([b.id, c.id], true)
    expect(await namesOf({ collection: city })).toEqual(['a', 'b'])
    expect(await namesOf({ show: 'favorites' })).toEqual(['b', 'c'])
    expect(await namesOf({ show: 'loose' })).toEqual(['c'])
    env.library.collections.remove(logo)
    expect((await catalog.detail(a.id))?.collections).toEqual([city])
    await catalog.remove(a.id)
    expect((await catalog.list({}, null)).facets.collections).toEqual({ [city]: 1 })
    env.library.collections.favorite([b.id], false)
    expect(await namesOf({ show: 'favorites' })).toEqual(['c'])
  })

  it('合集重名不收：不分大小写、全角半角、前后空格；改成自己的名字可以', () => {
    const id = create(' Logo ')
    expect(env.library.collections.create('ｌｏｇｏ')).toMatchObject({ ok: false, error: '已有合集「Logo」' })
    expect(env.library.collections.create('  ')).toMatchObject({ ok: false })
    expect(env.library.collections.rename(id, 'LOGO')).toEqual({ ok: true, id })
    expect(env.library.collections.rename('col_x', '别的')).toMatchObject({ ok: false, error: '合集已不存在' })
  })

  it('加入时当场新建，重名就一个都不加', async () => {
    const a = add('a')
    const city = create('城市')
    expect(env.library.collections.assign({ ids: [a.id], add: [city], remove: [], create: '城市' }).ok).toBe(false)
    expect(await namesOf({ collection: city })).toEqual([])
    const made = env.library.collections.assign({ ids: [a.id], add: [city], remove: [], create: '海边' })
    expect((await catalog.detail(a.id))?.collections.toSorted()).toEqual([city, made.ok ? made.id : ''].toSorted())
  })

  it('每项的个数是点它以后列出来的个数：跟着别的筛选和搜索变', async () => {
    const a = add('海边 1')
    add('海边 2', { kind: 'image', projectId: B })
    add('街道', { kind: 'image' })
    const city = create('城市')
    env.library.collections.assign({ ids: [a.id], add: [city], remove: [], create: null })
    env.library.collections.favorite([a.id], true)
    const { facets } = await catalog.list({ query: '海边', kind: 'image' }, null)
    expect(facets).toMatchObject({ all: 1, favorites: 0, loose: 1, collections: {}, projects: { [B]: 1 } })
    expect(facets.kinds).toEqual({ screen: 1, image: 1 })
    expect((await catalog.list({ collection: city }, null)).facets).toMatchObject({ all: 3, kinds: { screen: 1 } })
  })
})

describe('未使用', () => {
  it('分镜、镜头在用的、素材清单里的、成片都不算，能叠加筛选', async () => {
    const [free, inPanel, inProject] = [add('没人用'), add('分镜在用'), add('清单里')]
    const render = add('成片', { kind: 'render' })
    const kept = add('改过种类的成片')
    env.library.addRender(kept.id, { projectId: A, round: 1, composition: 'main', note: '', renderedAt: 1 })
    env.library.replaceRefs(B, [{ assetId: inProject.id, path: 'references/x.mov' }])
    used = [inPanel.id]
    expect(await namesOf({ show: 'unused' })).toEqual(['没人用'])
    expect(await catalog.unusedCount({})).toEqual({ count: 1, unanswered: [] })
    expect(await catalog.unusedCount({ kind: 'image' })).toEqual({ count: 0, unanswered: [] })
    expect([free.id, render.id]).toHaveLength(2)
  })

  it('有插件没查到时一个都不列，写明是哪个', async () => {
    add('没人用')
    unanswered = [SHOTLIST]
    const list = await catalog.list({ show: 'unused' }, null)
    expect(list.assets).toEqual([])
    expect(list.unanswered).toEqual([SHOTLIST])
    expect(await catalog.unusedCount({})).toEqual({ count: 0, unanswered: [SHOTLIST] })
  })
})

describe('一次删几个', () => {
  it('删之前分开：没人用的、分镜在用的、项目在用删不了的、成片', async () => {
    const [free, inPanel, inProject] = [add('没人用'), add('分镜在用'), add('清单里')]
    const render = add('成片', { kind: 'render' })
    env.library.replaceRefs(B, [{ assetId: inProject.id, path: 'references/x.mov' }])
    used = [inPanel.id, inProject.id]
    const plan = await catalog.deletePlan([free.id, inPanel.id, inProject.id, render.id, 'ast_gone'])
    expect(plan.free).toEqual([free.id, render.id])
    expect(plan.renders).toEqual([render.id])
    expect(plan.used.uses.map((use) => use.assetId)).toEqual([inPanel.id])
    expect(plan.locked.map(({ id, usedBy }) => [id, usedBy[0]?.path])).toEqual([[inProject.id, 'references/x.mov']])
  })

  it('能删的删掉，删不了的留着并写明，只通知一次', async () => {
    const [free, inProject] = [add('没人用'), add('清单里')]
    writeFile(env.gate.path(free.fileKey), 'x')
    env.library.replaceRefs(B, [{ assetId: inProject.id, path: 'references/x.mov' }])
    let told = 0
    env.library.onChange(() => {
      told += 1
    })
    const { deleted, kept } = await catalog.removeMany([free.id, inProject.id])
    expect(deleted).toEqual([free.id])
    expect(kept).toMatchObject([{ id: inProject.id, name: '清单里', error: expect.stringContaining('仍在使用') }])
    expect(existsSync(env.gate.path(free.fileKey))).toBe(false)
    expect(told).toBe(1)
  })

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('文件删不掉的，记录和合集都留着', async () => {
    const [stuck, free] = [add('占用着'), add('没人用')]
    writeFile(env.gate.path(stuck.fileKey), 'x')
    const city = create('城市')
    env.library.collections.assign({ ids: [stuck.id], add: [city], remove: [], create: null })
    const dir = path.dirname(env.gate.path(stuck.fileKey))
    chmodSync(dir, 0o500)
    try {
      const { deleted, kept } = await catalog.removeMany([stuck.id, free.id])
      expect(deleted).toEqual([free.id])
      expect(kept.map((each) => each.id)).toEqual([stuck.id])
      expect(await namesOf({ collection: city })).toEqual(['占用着'])
    } finally {
      chmodSync(dir, 0o700)
    }
  })
})
