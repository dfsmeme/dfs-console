import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { AssetDetail, AssetItem } from '../shared/api.ts'
import { openDatabase } from './db.ts'
import { sha256Text } from './hash.ts'
import { Library } from './library.ts'
import {
  type AssetTools,
  callTool,
  createMcpHandler,
  currentProjectScope,
  FIND_ASSETS,
  GET_ASSET,
  LOOK_AT_ASSET,
  lookPlan,
  mcpInstructions,
  toolsFor,
  usedInProjectLink,
  wholeLibrary,
} from './mcp.ts'
import { EMPTY_INFO } from './probe.ts'
import { assetLink, SAVE_TO_LIBRARY } from './save-tool.ts'
import { makeLibrary, videoRecord } from './testing.ts'
import { TRANSCRIBE_ASSET } from './transcribe-tool.ts'
import { CUT_VOICEOVER } from './voice-cut-tool.ts'

const A = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
const item: AssetItem = {
  id: 'ast_01ARYZ6S41TSV4RRFFQ69G5FAV' as AssetItem['id'],
  name: 'r01.mov',
  kind: 'screen',
  mimeType: 'video/quicktime',
  size: 1024,
  duration: 12.3456,
  width: 3840,
  height: 2160,
  projectId: A as AssetItem['projectId'],
  uploadedAt: Date.UTC(2026, 10, 3),
  ext: '.mov',
  folderPath: null,
  media: 'video',
  projectName: '003_editor_tour',
  projectDir: null,
  imported: false,
  originalPlayable: false,
  derived: { thumbnail: 'ready', waveform: 'none', preview: 'running', previewProgress: 0.4, previewError: null },
  favorite: false,
  collections: [],
}

const photo: AssetItem = {
  ...item,
  id: 'ast_01ARYZ6S41TSV4RRFFQ69G5FAW' as AssetItem['id'],
  name: '截图 1.png',
  kind: 'image',
  mimeType: 'image/png',
  duration: null,
  width: 1080,
  height: 1920,
  uploadedAt: Date.UTC(2026, 10, 4),
  media: 'image',
}

const voice: AssetItem = {
  ...item,
  id: 'ast_01ARYZ6S41TSV4RRFFQ69G5FAX' as AssetItem['id'],
  name: '录音 (3301).wav',
  kind: 'audio',
  duration: 708.2,
  width: null,
  height: null,
  uploadedAt: Date.UTC(2026, 10, 2),
  media: 'audio',
}

const COLLECTIONS = [
  { id: 'col_city', name: '城市空镜' },
  { id: 'col_logo', name: 'Logo' },
]

function tools(calls: unknown[] = [], library: AssetItem[] = [item, photo, voice]): AssetTools {
  return {
    search: {
      sourceLevel: () => [],
      missingDurations: () => [],
      findPage: (filter, cursor, limit) => {
        calls.push(filter)
        const db = openDatabase(':memory:')
        try {
          const store = new Library(db)
          for (const { id, name } of COLLECTIONS)
            db.prepare('INSERT INTO collections (id, name, created_at) VALUES (?, ?, 0)').run(id, name)
          for (const asset of library) {
            store.insert(videoRecord(asset.name, A, { ...asset, hash: sha256Text(asset.id) }))
            if (asset.favorite) store.collections.favorite([asset.id], true)
            if (asset.collections.length)
              store.collections.assign({ ids: [asset.id], add: asset.collections, remove: [], create: null })
          }
          return store.findPage(filter, cursor, limit)
        } finally {
          db.close()
        }
      },
    },
    matchingTranscripts: async () => [],
    inspectDuration: async () => false,
    collections: () => COLLECTIONS,
    detail: async (id): Promise<AssetDetail | null> => {
      const found = library.find((asset) => asset.id === id)
      return found
        ? {
            ...found,
            hash: 'a'.repeat(64),
            info: { ...EMPTY_INFO, fps: 30, videoCodec: 'prores' },
            sourcePath: '/x/r01.mov',
            projects: [],
            renders: [],
            usedBy: [],
            projectNamesKnown: true,
          }
        : null
    },
    resolveProject: async (text) => (text.startsWith('003') ? [A] : []),
    frames: async (id, times, width) => {
      calls.push({ frames: times, id, width })
      return times.map((at) => ({ at, data: at === 5 ? null : 'aGk=', compressed: true }))
    },
    still: async (id, side) => {
      calls.push({ still: id, side })
      return { at: 0, data: 'aW1n', compressed: false }
    },
    save: {
      inWorktree: async () => false,
      run: async () => {
        throw new Error('unused')
      },
    },
    transcribe: async (id, waitMs) => {
      calls.push({ transcribe: id, waitMs })
      return { state: 'waiting' }
    },
    uses: async (id) => {
      return {
        uses: [
          {
            assetId: id,
            projectId: A,
            projectName: '003',
            projectDir: null,
            plugin: 'storyboard',
            kind: 'panel',
            kindName: { zh: '分镜', en: 'Panel' },
            itemId: 'p1',
            code: 'P01',
            name: '开场',
          },
        ],
        unanswered: [{ plugin: 'shotlist', name: { zh: '镜头', en: 'Shots' }, reason: 'failed' }],
        projectNamesKnown: true,
      }
    },
  }
}

function partsOf(result: Awaited<ReturnType<typeof callTool>>) {
  return result.content.map((part) => (part.type === 'text' ? part.text : part.type))
}

function textOf(result: Awaited<ReturnType<typeof callTool>>) {
  const first = result.content[0]
  return first?.type === 'text' ? first.text : ''
}

describe('给助手的工具', () => {
  it('五个只读工具，另有剪录音和存进素材库', () => {
    expect(toolsFor().map((tool) => [tool.name, tool.annotations?.readOnlyHint])).toEqual([
      [FIND_ASSETS, true],
      [GET_ASSET, true],
      [LOOK_AT_ASSET, true],
      [TRANSCRIBE_ASSET, true],
      [CUT_VOICEOVER, false],
      ['get_asset_file', true],
      [SAVE_TO_LIBRARY, false],
    ])
  })

  it('看画面：整个素材等间隔取，也能给几个时刻、缩到一段', () => {
    expect(lookPlan({}, 120, 16)).toEqual({
      ok: true,
      times: [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110],
      step: 10,
      cut: 0,
    })
    expect(lookPlan({ from: '3:59', to: 241, count: 4 }, 1100, 16)).toMatchObject({
      times: [239, 239.5, 240, 240.5],
      step: 0.5,
    })
    expect(lookPlan({ times: [1, '0:02.5', 3] }, 10, 2)).toEqual({ ok: true, times: [1, 2.5], step: null, cut: 1 })
    expect(lookPlan({ from: 50, to: 900 }, 60, 16)).toMatchObject({ ok: true, step: 10 / 12 })
    expect(lookPlan({ from: 70 }, 60, 16)).toEqual({ ok: false, error: 'to 要晚于 from（素材长 1:00.0）' })
    expect(lookPlan({ times: ['abc'] }, 60, 16)).toMatchObject({ ok: false })
    expect(lookPlan({}, null, 16)).toMatchObject({ ok: false })
  })

  it('看画面：每张前一行写第几张和时刻，取不到的写明；不是视频的回错误', async () => {
    const calls: unknown[] = []
    const result = await callTool(tools(calls), LOOK_AT_ASSET, { asset_id: item.id, times: [1, 5] }, null)
    expect(calls).toEqual([{ frames: [1, 5], id: item.id, width: 480 }])
    expect(partsOf(result)).toEqual([
      'r01.mov，长 0:12.3，3840×2160 横；用的压缩版；2 张',
      '第 1 张 0:01.0',
      'image',
      '第 2 张 0:05.0（没取到）',
      '要细看就把 from、to 缩到看中的两张之间再看',
    ])
    expect(result._meta).toEqual({ 'dfs/subject': 'r01.mov' })
    const big = await callTool(tools(), LOOK_AT_ASSET, { asset_id: item.id, size: 'large', count: 9 }, null)
    expect(textOf(big)).toContain('6 张，每张往后 2.1 秒')
    expect(big.content.at(-1)).toMatchObject({ text: expect.stringContaining('少取了 3 张') })
    expect((await callTool(tools(), LOOK_AT_ASSET, { asset_id: 'ast_x' }, null)).isError).toBe(true)
    expect((await callTool(tools(), LOOK_AT_ASSET, { asset_id: item.id, size: 'huge' }, null)).isError).toBe(true)
    expect(textOf(await callTool(tools(), LOOK_AT_ASSET, { asset_id: voice.id }, null))).toContain('没有能看的画面')
  })

  it('一张都没取到、原件又读不到时，说清是读不到原件', async () => {
    const lost = {
      ...tools(),
      frames: async (_id: string, times: number[]) => times.map((at) => ({ at, data: null, compressed: false })),
      unreadable: async () => 'ENOENT',
    }
    const result = await callTool(lost, LOOK_AT_ASSET, { asset_id: item.id, times: [1] }, null)
    expect(result.isError).toBe(true)
    expect(textOf(result)).toMatch(/^读不到「r01\.mov」的原件（ENOENT）/)
  })

  it('看图片：一张按长边缩的小图，前一行写名字、宽×高、横竖', async () => {
    const calls: unknown[] = []
    const result = await callTool(tools(calls), LOOK_AT_ASSET, { asset_id: photo.id, size: 'large' }, null)
    expect(calls).toEqual([{ still: photo.id, side: 1280 }])
    expect(partsOf(result)).toEqual(['截图 1.png，图片，1080×1920 竖', 'image'])
    expect(result._meta).toEqual({ 'dfs/subject': '截图 1.png' })
  })

  it('一次看几个：一个素材一张小图，视频取缩略图那一刻，录音和不在的跳过并写明', async () => {
    const calls: unknown[] = []
    const result = await callTool(
      tools(calls),
      LOOK_AT_ASSET,
      { asset_ids: [photo.id, 'ast_gone', item.id, voice.id, photo.id] },
      null,
    )
    expect(result.isError).toBeUndefined()
    expect(result._meta).toEqual({ 'dfs/subject': '截图 1.png、r01.mov' })
    expect(calls).toEqual(
      expect.arrayContaining([
        { still: photo.id, side: 480 },
        { frames: [1.235], id: item.id, width: 480 },
      ]),
    )
    expect(partsOf(result)).toEqual([
      '看了 2 个，跳过 2 个',
      `第 1 个 截图 1.png（${photo.id}）：图片，1080×1920 竖`,
      'image',
      `第 2 个 r01.mov（${item.id}）：录屏，长 0:12.3，3840×2160 横，取 0:01.2`,
      'image',
      `跳过了：ast_gone（素材库里没有）、录音 (3301).wav（${voice.id}，录音，没有画面）\n看一个视频的几个时刻用 asset_id 加 times 或 from、to`,
    ])
  })

  it('一次看几个：超过上限的写明没看哪几个，和看时刻的参数不混用', async () => {
    const many = Array.from({ length: 8 }, (_, at) => ({ ...photo, id: `ast_${at}` as AssetItem['id'] }))
    const result = await callTool(
      tools([], many),
      LOOK_AT_ASSET,
      { asset_ids: many.map((one) => one.id), size: 'large' },
      null,
    )
    expect(partsOf(result).filter((part) => part === 'image')).toHaveLength(6)
    expect(textOf(result)).toBe('看了 6 个，没看 2 个')
    expect(partsOf(result).at(-1)).toContain('这些没看，再调一次：ast_6、ast_7')
    const mixed = await callTool(tools(), LOOK_AT_ASSET, { asset_ids: [photo.id], times: [1] }, null)
    expect(mixed.isError).toBe(true)
    expect((await callTool(tools(), LOOK_AT_ASSET, { asset_ids: [] }, null)).isError).toBe(true)
  })

  it('找素材：一行一个，头上写总数和各种类几个，翻页到底不漏不重', async () => {
    const library = Array.from({ length: 121 }, (_, at) => ({
      ...(at % 3 === 0 ? item : at % 3 === 1 ? photo : voice),
      id: `ast_${String(at).padStart(3, '0')}` as AssetItem['id'],
      uploadedAt: Date.UTC(2026, 10, 1) + Math.floor(at / 2) * 1000,
    }))
    const first = textOf(await callTool(tools([], library), FIND_ASSETS, {}, null)).split('\n')
    expect(first.slice(0, 2)).toEqual([`范围：${wholeLibrary()}`, '共 121：录屏 41、录音 40、图片 40'])
    const cursor = /cursor: "([^"]+)"/.exec(first[2] as string)?.[1]
    expect(first[2]).toContain('这页第 1–100 个')
    const rows = first.filter((line) => line.startsWith('ast_'))
    expect(rows).toHaveLength(100)
    const second = textOf(await callTool(tools([], library), FIND_ASSETS, { cursor }, null)).split('\n')
    expect(second[2]).toBe('这页第 101–121 个（最新传的在前）；翻到底了')
    const ids = [...rows, ...second.filter((line) => line.startsWith('ast_'))].map((line) => line.split(' | ')[0])
    expect(new Set(ids).size).toBe(121)
    const whole = textOf(await callTool(tools([], library), FIND_ASSETS, { limit: 200 }, null))
    expect(whole).toContain('这页第 1–121 个（最新传的在前）；翻到底了')
    expect((await callTool(tools([], library), FIND_ASSETS, { cursor: 'abc' }, null)).isError).toBe(true)
    expect((await callTool(tools([], library), FIND_ASSETS, {}, null))._meta).toBeUndefined()
    const found = await callTool(tools([], library), FIND_ASSETS, { query: '片头', kind: 'image' }, null)
    expect(found._meta).toEqual({ 'dfs/subject': '片头 · 图片' })
  })

  it('分层只列当前项目，筛选翻页不拉远端清单或触发分析', async () => {
    const { db, library } = makeLibrary('unused')
    try {
      const source = { source: 'src_test', root: '/private' }
      for (const [i, folder] of ['A', 'B', 'A', 'hidden'].entries()) {
        const row = videoRecord(folder === 'B' ? '备用' : 'take.mov', folder === 'hidden' ? 'another' : A, {
          duration: i + 1,
          uploadedAt: 1,
        })
        library.insert(row, { ...source, path: `Review/${folder}/take.mov` })
        if (folder === 'B') library.rememberLocation(row.id, { ...source, path: 'Review/B/dup.mov' })
      }
      const linked = videoRecord('also.mov', 'other')
      library.insert(linked, { source: 'src_other', root: '/private', path: 'Private/alias.mov' })
      library.rememberLocation(linked.id, { source: 'src_linked', root: '/disk', path: 'Shared/OK/also.mov' })
      library.linkProject(linked.id, A, true, true)
      db.prepare("INSERT INTO linked_sources(id,root,identity,scope) VALUES('src_linked','/disk','key','{}')").run()
      db.prepare("INSERT INTO source_projects VALUES('src_linked','OK',?)").run(A)
      const api = tools()
      api.search = library
      api.remote = {
        ...({} as NonNullable<AssetTools['remote']>),
        list: async () => {
          throw new Error('remote')
        },
      }
      const ask = async (fields: object) =>
        textOf(await callTool(api, FIND_ASSETS, { project: 'current', ...fields }, A))
      const root = await ask({ browse: true })
      expect(root).toContain('src_test | "Review" | 3')
      expect(root).not.toMatch(/private|ast_|take.mov/i)
      expect(root).toContain('src_linked | "Shared" | 1')
      expect(await ask({ query: 'alias' })).toContain('共 0')
      expect(await ask({ source: 'src_other' })).toContain('共 0')
      const folder = { source: 'src_test', folder: 'Review' }
      const page = await ask({ ...folder, browse: true, limit: 1 })
      expect(page).toContain('"Review/A" | 2')
      expect(page).toContain('folders-1')
      const next = await ask({ ...folder, browse: true, cursor: 'folders-1' })
      expect(next).toContain('"Review/B" | 1')
      expect(next).not.toContain('hidden')
      const filter = { ...folder, kind: 'screen', query: 'take', minSeconds: 2, maxSeconds: 3, limit: 1 }
      const first = await ask(filter)
      expect(first).toContain('共 2')
      const cursor = /cursor: "([^"]+)"/.exec(first)?.[1]
      const second = await ask({ ...filter, cursor })
      expect(second).toContain('第 2–2 个')
      expect(first).toContain('Review/A/take.mov')
      expect(second).toContain('备用 | "Review/B/take.mov"')
      const sub = { ...folder, folder: 'Review/B' }
      expect(await ask({ ...sub, query: 'TAKE.mov' })).toContain('Review/B/take.mov')
      expect(await ask({ ...sub, query: '备用' })).toContain('Review/B/dup.mov')
      expect(await ask(sub)).toContain('Review/B/dup.mov')
      expect(await ask({ ...folder, transcript: 'new' })).toContain('共 0')
      const extra = videoRecord('short.mov', A, { duration: null, preservation: 'external' })
      library.insert(extra)
      const pending = videoRecord('long.mov', A, { duration: null, preservation: 'external' })
      library.insert(pending)
      const probed: string[] = []
      api.inspectDuration = async (id) => {
        probed.push(id)
        db.prepare('UPDATE assets SET duration=? WHERE id=?').run(id === pending.id ? 30 : 2, id)
        return true
      }
      const durations = { limit: 1, maxSeconds: 3, query: 'mov' }
      const skip = await ask(durations)
      expect(skip).toContain('还有素材未查时长')
      expect(probed).toEqual([pending.id])
      expect(await ask({ ...durations, cursor: /cursor: "([^"]+)"/.exec(skip)?.[1] })).toContain('short.mov')
      await ask(durations)
      expect(probed).toEqual([pending.id, extra.id])
      for (const fields of [
        { ...folder, machine: 'elsewhere' },
        { folder: 'Review' },
        { minSeconds: -1 },
        { minSeconds: 2, maxSeconds: 1 },
      ])
        expect((await callTool(api, FIND_ASSETS, fields, A)).isError).toBe(true)
    } finally {
      db.close()
    }
  })

  it('找素材：名字长时一页少放几个，清单不超过约 8 KB，照样翻到底', async () => {
    const library = Array.from({ length: 121 }, (_, at) => ({
      ...photo,
      id: `ast_${String(at).padStart(3, '0')}` as AssetItem['id'],
      name: `${'很长的名字'.repeat(10)}-${at}.png`,
      uploadedAt: Date.UTC(2026, 10, 1) + at * 1000,
    }))
    const ids: string[] = []
    let cursor: string | undefined
    let calls = 0
    do {
      const result = textOf(await callTool(tools([], library), FIND_ASSETS, { limit: 200, cursor }, null))
      expect(Buffer.byteLength(result)).toBeLessThan(9000)
      ids.push(
        ...result
          .split('\n')
          .filter((line) => line.startsWith('ast_'))
          .map((line) => line.split(' | ')[0] as string),
      )
      cursor = /cursor: "([^"]+)"/.exec(result)?.[1]
      calls += 1
    } while (cursor)
    expect(calls).toBe(3)
    expect(new Set(ids).size).toBe(121)
  })

  it('找素材：每行写 ID、名字、种类、时长或宽×高，链接的写法写一次', async () => {
    const lines = textOf(await callTool(tools(), FIND_ASSETS, {}, null)).split('\n')
    expect(lines).toEqual([
      `范围：${wholeLibrary()}`,
      '共 3：录屏 1、录音 1、图片 1',
      '这页第 1–3 个（最新传的在前）；翻到底了',
      '素材的 link：/g/assets?view=asset%3D<ID>，<ID> 换成素材 ID',
      'ID | 名字 | 种类 | 时长 | 宽×高',
      `${photo.id} | 截图 1.png | 图片 | 1080×1920`,
      `${item.id} | r01.mov | 录屏 | 0:12.3 | 3840×2160`,
      `${voice.id} | 录音 (3301).wav | 录音 | 11:48.2`,
    ])
    expect(textOf(await callTool(tools(), FIND_ASSETS, { kind: 'render' }, null))).toBe(
      `范围：${wholeLibrary()}，只看成片\n共 0\n没有找到`,
    )
  })

  it('找素材：current 是会话所在的项目，也能写项目名字', async () => {
    const calls: unknown[] = []
    const result = await callTool(tools(calls), FIND_ASSETS, { kind: 'screen', project: 'current', query: 'r0' }, A)
    expect(calls).toEqual([{ query: 'r0', kind: 'screen', project: [A], favorite: false, collection: null }])
    expect(textOf(result).split('\n')[0]).toBe(`范围：${currentProjectScope()}，名字或路径含"r0"，只看录屏`)
    const named = await callTool(tools(calls), FIND_ASSETS, { project: '003_editor_tour' }, null)
    expect(calls.at(-1)).toMatchObject({ project: [A] })
    expect(textOf(named)).toContain('范围：项目 003_editor_tour')
  })

  it('不写 project 查整个素材库，会话在项目里也一样', async () => {
    const calls: unknown[] = []
    const result = await callTool(tools(calls), FIND_ASSETS, { kind: 'screen' }, A)
    expect(calls).toEqual([{ query: null, kind: 'screen', project: undefined, favorite: false, collection: null }])
    expect(textOf(result)).toContain(`范围：${wholeLibrary()}，只看录屏`)
  })

  it('说明里写清楚：不写 project 查全部，问这个项目才写 current；先查不凭记忆是规矩', () => {
    const find = toolsFor().find((tool) => tool.name === FIND_ASSETS)
    expect(find?.description).toContain('project 不写（默认）查整个素材库')
    expect(find?.description).toContain('只在问"这个工程、这个项目里的"时用')
    expect(JSON.stringify(find?.inputSchema)).toContain('不写：整个素材库（默认）')
    expect(mcpInstructions()).not.toContain('先调 find_assets 查')
    expect(readFileSync(fileURLToPath(new URL('../agent/find.md', import.meta.url)), 'utf8')).toContain(
      '必须先用素材插件的 find_assets',
    )
    expect(mcpInstructions()).not.toContain('find_assets')
  })

  it('参数不对、找不到时说清楚', async () => {
    expect(textOf(await callTool(tools(), FIND_ASSETS, { kind: 'music' }, null))).toContain('kind 只能是')
    expect(textOf(await callTool(tools(), FIND_ASSETS, { project: 'current' }, null))).toContain('没有当前项目')
    expect(textOf(await callTool(tools(), FIND_ASSETS, { project: '999' }, null))).toBe('没有叫 999 的项目')
    expect(textOf(await callTool(tools(), GET_ASSET, { id: 'ast_x' }, null))).toBe('素材库里没有 ast_x')
  })

  it('看素材的信息', async () => {
    const detail = JSON.parse(textOf(await callTool(tools(), GET_ASSET, { id: item.id }, null)))
    expect(detail).toMatchObject({ videoCodec: 'prores', fps: 30, importedFrom: '/x/r01.mov', preview: '还在做' })
    expect(detail.link).toBe(assetLink(item.id))
    expect(detail.usedIn).toEqual([{ project: '003', projectId: A, kind: '分镜', code: 'P01', name: '开场', id: 'p1' }])
    expect(detail.usesNotChecked).toEqual(['镜头'])
  })

  it('能点的地址：素材在工作面板里打开素材库并选中，被用着的一处进那个项目、在剪辑里定位', () => {
    expect(assetLink('ast_01')).toBe('/g/assets?view=asset%3Dast_01')
    expect(usedInProjectLink(A, 'remotion/public/assets/r01.mov')).toBe(
      `/p/${A}?tab=editor&view=file%3Dremotion%252Fpublic%252Fassets%252Fr01.mov`,
    )
    expect(mcpInstructions()).toContain('『找素材』')
    expect(mcpInstructions()).not.toContain('原样写进回复')
  })

  it('按 MCP 的 HTTP 方式应答，从请求头取当前项目', async () => {
    const calls: unknown[] = []
    const handle = createMcpHandler(tools(calls), 'x-dfs-project-id')
    const res = await handle(
      new Request('http://127.0.0.1/mcp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'x-dfs-project-id': A,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: FIND_ASSETS, arguments: { project: 'current' } },
        }),
      }),
    )
    expect(res.status).toBe(200)
    expect(calls).toEqual([{ query: null, kind: null, project: [A], favorite: false, collection: null }])
  })
})

describe('按合集和收藏找', () => {
  const marked = [
    { ...item, favorite: true, collections: ['col_city', 'col_logo'] },
    { ...photo, collections: ['col_logo'] },
    voice,
  ]
  const ask = async (args: Record<string, unknown>) => {
    const result = await callTool(tools([], marked), FIND_ASSETS, args, A)
    return { error: result.isError === true, text: (result.content[0] as { text: string }).text }
  }

  it('合集写名字（不分大小写）或 ID，收藏和合集一起筛；每行写着收藏和所在的合集', async () => {
    const logo = (await ask({ collection: 'logo' })).text
    expect(logo).toContain('合集「Logo」里的')
    expect(logo).toContain(marked[0]?.id)
    expect(logo).toContain(marked[1]?.id)
    expect(logo).not.toContain(voice.id)
    expect(logo).toContain('已收藏 | 合集：城市空镜、Logo')
    expect((await ask({ collection: 'col_logo', favorite: true })).text).not.toContain(marked[1]?.id)
  })

  it('没有这个合集时列出现有的，不当成没有素材', async () => {
    const answer = await ask({ collection: '海边' })
    expect(answer.error).toBe(true)
    expect(answer.text).toContain('城市空镜、Logo')
  })

  it('工具说明里不写合集名，加了合集工具列表也不变', () => {
    expect(JSON.stringify(toolsFor())).not.toContain('城市空镜')
  })
})
