import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { STYLES_API, StyleList, StyleResponse } from '@dfs/contracts'
import { afterEach, describe, expect, it } from 'vitest'
import type {
  CurationThreadResult,
  CurationThreadState,
  DraftResult,
  ImportResult,
  MaterialFile,
  MaterialText,
  StyleResult,
  StylesResponse,
} from '../shared/api.ts'
import { type AppDeps, createApp, PACKAGE_TOO_BIG } from './app.ts'
import { BLOBS_DIR } from './blobs.ts'
import { SKIP_GIT } from './folder.ts'
import { Importer } from './importer.ts'
import { finishDraft, makeZip, PNG, testLibrary } from './testing.ts'

let lib: ReturnType<typeof testLibrary> | null = null

afterEach(() => {
  lib?.cleanup()
  lib = null
})

function setup(
  threads?: AppDeps['threads'],
  coverFrom: AppDeps['media']['coverFrom'] = async () => null,
  thumb: AppDeps['media']['thumb'] = () => ({ state: 'none' }),
) {
  lib = testLibrary()
  const { library, drafts } = lib
  const importer = new Importer(library, drafts, { coverFrom: async () => null })
  const app = createApp({
    library,
    drafts,
    importer,
    media: { coverFrom, thumb },
    stages: { list: async () => ({ stages: [], error: null }) },
    uses: { of: async () => ({ ok: true, used: [], unknown: [] }) },
    ...(threads ? { threads } : {}),
  })
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
    (await app.request(`/${path}`, {
      method,
      ...(body === undefined
        ? { headers }
        : body instanceof Uint8Array
          ? { body: new Blob([body]), headers }
          : { body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } }),
    })) as Response
  const imported = async (zip: Buffer, name = '深色粒子风') => {
    const res = await call('POST', `api/imports?name=${encodeURIComponent(name)}`, new Uint8Array(zip))
    return (await res.json()) as ImportResult
  }
  const importedStyle = async (zip: Buffer, name = '深色粒子风') => {
    const result = await imported(zip, name)
    if (!result.ok || !('draft' in result)) throw new Error(result.ok ? '没有交给助手整理' : result.error)
    return { style: await finishDraft(drafts, result.draft.id), skipped: result.skipped }
  }
  return { lib, library, drafts, call, imported, importedStyle }
}

const PACKAGE = makeZip([
  { name: '深色粒子风_v1/00_索引.md', data: '# 索引\n\n先读 02。', utf8: true },
  { name: '深色粒子风_v1/案例/参考图.png', data: PNG, utf8: true },
  { name: '深色粒子风_v1/assets/fonts/a.otf', data: 'FONT', utf8: true },
  { name: '深色粒子风_v1/app/index.html', data: '<script>alert(1)</script>', utf8: true },
  { name: '深色粒子风_v1/../x.txt', data: 'x', utf8: true },
])

describe('分镜插件照 contracts 调的接口', () => {
  it('新建只写长相，列出来，按 ID 读：look 是长相一节', async () => {
    const { call } = setup()
    const made = StyleResponse.parse(
      await (
        await call('POST', STYLES_API.list, {
          name: '深底',
          look: '深底，一个强调色',
          coverPng: PNG.toString('base64'),
        })
      ).json(),
    )
    if (!made.ok) throw new Error(made.error)
    expect(made.style).toMatchObject({
      name: '深底',
      look: '深底，一个强调色',
      brand: false,
      cover: true,
      sectionExamples: {},
    })
    const list = StyleList.parse(await (await call('GET', STYLES_API.list)).json())
    expect(list.styles).toEqual([made.style])
    expect(StyleResponse.parse(await (await call('GET', STYLES_API.item(made.style.id))).json())).toEqual(made)
    const cover = await call('GET', STYLES_API.cover(made.style.id))
    expect(cover.headers.get('content-type')).toBe('image/png')
    expect(cover.headers.get('content-security-policy')).toBe('sandbox')
  })

  it('整理中的不列出来，按 ID 读写明整理中；整理完列得出', async () => {
    const { call, imported, drafts } = setup()
    const result = await imported(PACKAGE)
    if (!result.ok || !('draft' in result)) throw new Error('没有交给助手整理')
    const id = result.draft.id
    expect(StyleList.parse(await (await call('GET', STYLES_API.list)).json()).styles).toEqual([])
    expect(StyleResponse.parse(await (await call('GET', STYLES_API.item(id))).json())).toMatchObject({
      ok: false,
      curating: true,
      error: expect.stringContaining('整理中'),
    })
    await finishDraft(drafts, id)
    expect(StyleList.parse(await (await call('GET', STYLES_API.list)).json()).styles[0]).toMatchObject({
      id,
      look: '深底。',
    })
  })
})

describe('显示的封面', () => {
  const LOOK = '照「暖白」这种风格定画面长什么样。\n底色 #faf7f0，字 #1A1A1A，强调 #39FF14、#39ff14。'
  const blobCount = (dir: string) => readdirSync(dir, { recursive: true }).length

  it('封面 → 第一个图片示例（视频取得到帧才用）→ 长相里的色卡 → 没有；只显示，不写盘、不记版本', async () => {
    let frame: Buffer | null = null
    const { call, lib } = setup(undefined, async () => frame)
    const made = StyleResponse.parse(
      await (await call('POST', STYLES_API.list, { name: '暖白 <纸>', look: LOOK })).json(),
    )
    if (!made.ok) throw new Error(made.error)
    const id = made.style.id
    expect(made.style.shownCover).toBe('swatch')
    const files = blobCount(lib.dir)

    const swatch = await call('GET', STYLES_API.shownCover(id))
    expect(swatch.headers.get('content-type')).toBe('image/svg+xml')
    expect(swatch.headers.get('content-security-policy')).toBe('sandbox')
    const svg = await swatch.text()
    expect(svg).toContain('<rect width="640" height="360" fill="#FAF7F0"/>')
    expect(svg.match(/fill="#39FF14"/g)).toHaveLength(1)
    expect(svg).toContain('fill="#111111"')
    expect(svg).toContain('暖白 &#60;纸&#62;')
    const etag = swatch.headers.get('etag') ?? ''
    expect((await call('GET', STYLES_API.shownCover(id), undefined, { 'if-none-match': etag })).status).toBe(304)
    expect(blobCount(lib.dir)).toBe(files)
    expect(lib.library.history(id)).toHaveLength(1)
    expect((await call('GET', STYLES_API.cover(id))).status).toBe(404)

    const video = (await (
      await call('POST', `api/styles/${id}/examples?version=1&name=clip.mp4`, new Uint8Array([0, 0, 0, 24]))
    ).json()) as StyleResult
    expect(video).toMatchObject({ ok: true, style: { shownCover: 'example' } })
    expect((await call('GET', STYLES_API.shownCover(id))).headers.get('content-type')).toBe('image/svg+xml')
    frame = Buffer.from([0xff, 0xd8, 0xff])
    const grabbed = await call('GET', STYLES_API.shownCover(id))
    expect(grabbed.headers.get('content-type')).toBe('image/jpeg')
    expect(Buffer.from(await grabbed.arrayBuffer())).toEqual(frame)

    await call('POST', `api/styles/${id}/examples?version=2&name=a.png`, new Uint8Array(PNG))
    frame = null
    expect((await call('GET', STYLES_API.shownCover(id))).headers.get('content-type')).toBe('image/png')

    const covered = (await (
      await call('PUT', `api/styles/${id}/cover?version=3`, new Uint8Array(PNG))
    ).json()) as StyleResult
    expect(covered).toMatchObject({ ok: true, style: { cover: true, shownCover: 'cover' } })
    const shown = await call('GET', STYLES_API.shownCover(id))
    expect(shown.headers.get('etag')).toBe((await call('GET', STYLES_API.cover(id))).headers.get('etag'))
  })

  it('长相里没有色值、也没有示例：不给图', async () => {
    const { call } = setup()
    const made = StyleResponse.parse(await (await call('POST', STYLES_API.list, { name: '素', look: '黑白。' })).json())
    if (!made.ok) throw new Error(made.error)
    expect(made.style.shownCover).toBeNull()
    expect((await call('GET', STYLES_API.shownCover(made.style.id))).status).toBe(204)
    expect((await call('GET', STYLES_API.shownCover('sty_01J0000000000000000000000Z'))).status).toBe(204)
  })
})

describe('导入', () => {
  it('原件先存档、标整理中：去掉唯一的顶层目录、跳过的写明原因、第一张图当封面；放弃连原件一起清掉', async () => {
    const { imported, call, library, lib } = setup()
    const result = await imported(PACKAGE)
    if (!result.ok || !('draft' in result)) throw new Error('没有交给助手整理')
    const id = result.draft.id
    expect(result.draft).toMatchObject({
      kind: 'import',
      name: '深色粒子风',
      cover: true,
      source: 'package.zip',
      originals: { files: 4 },
      materials: { files: 4 },
      record: { entries: [] },
      usage: [],
      examples: 1,
    })
    expect(result.skipped).toEqual([{ path: '深色粒子风_v1/../x.txt', reason: '路径含 ..' }])
    expect(library.list()).toEqual([])
    const listed = (await (await call('GET', 'api/styles')).json()) as StylesResponse
    expect(listed.drafts.map((draft) => [draft.id, draft.kind])).toEqual([[id, 'import']])
    const originals = (await (await call('GET', `api/drafts/${id}/files/originals`)).json()) as {
      files: MaterialFile[]
    }
    expect(originals.files.map((file) => file.path)).toEqual([
      '00_索引.md',
      'app/index.html',
      'assets/fonts/a.otf',
      '案例/参考图.png',
    ])
    const text = (await (
      await call('GET', `api/drafts/${id}/files/originals/${encodeURIComponent('00_索引.md')}?text`)
    ).json()) as MaterialText
    expect(text).toMatchObject({ ok: true, text: '# 索引\n\n先读 02。' })
    const thread = (await (
      await call('PUT', `api/drafts/${id}/thread`, { threadId: 'thr_1', title: '整理风格', link: '/t/thr_1' })
    ).json()) as DraftResult
    expect(thread).toMatchObject({ ok: true, draft: { thread: { id: 'thr_1', link: '/t/thr_1' } } })
    expect(await (await call('GET', `api/drafts/${id}/thread`)).json()).toEqual({ ok: true, state: null })
    expect(await (await call('GET', `api/drafts/${id}/cover`)).headers.get('content-type')).toBe('image/png')
    expect(await (await call('DELETE', `api/drafts/${id}`)).json()).toEqual({ ok: true })
    expect(await (await call('GET', `api/drafts/${id}`)).json()).toMatchObject({ ok: false })
    expect(lib.db.prepare('SELECT COUNT(*) AS n FROM draft_files').get()).toEqual({ n: 0 })
    expect(
      readdirSync(path.join(lib.dir, BLOBS_DIR), { recursive: true }).filter((name) =>
        /[0-9a-f]{64}$/.test(String(name)),
      ),
    ).toEqual([])
  })

  it('整理的对话还在做、停了还是删了，问工作台', async () => {
    const asked: string[] = []
    const states: Record<string, CurationThreadState> = { thr_1: 'working', thr_2: 'stopped' }
    const { imported, call } = setup({
      threadState: async (threadId) => {
        asked.push(threadId)
        return states[threadId] ?? 'gone'
      },
    })
    const result = await imported(PACKAGE)
    if (!result.ok || !('draft' in result)) throw new Error('没有交给助手整理')
    const id = result.draft.id
    const stateOf = async () => (await (await call('GET', `api/drafts/${id}/thread`)).json()) as CurationThreadResult
    expect(await stateOf()).toEqual({ ok: true, state: null })
    for (const [threadId, state] of [
      ['thr_1', 'working'],
      ['thr_2', 'stopped'],
      ['thr_3', 'gone'],
    ] as const) {
      await call('PUT', `api/drafts/${id}/thread`, { threadId, title: '整理风格', link: `/t/${threadId}` })
      expect(await stateOf()).toEqual({ ok: true, state })
    }
    expect(asked).toEqual(['thr_1', 'thr_2', 'thr_3'])
    expect(await (await call('GET', 'api/drafts/sty_nope/thread')).json()).toMatchObject({ ok: false })
  })

  it('填本机文件夹的路径：跳过链接和 .git，原件照样存档', async () => {
    const { call, lib } = setup()
    const dir = path.join(lib.dir, '深色粒子风_v1')
    mkdirSync(path.join(dir, 'app'), { recursive: true })
    mkdirSync(path.join(dir, '.git'), { recursive: true })
    writeFileSync(path.join(dir, '00_索引.md'), '# 索引')
    writeFileSync(path.join(dir, 'app', 'index.html'), '<p>x</p>')
    writeFileSync(path.join(dir, '.git', 'HEAD'), 'ref')
    symlinkSync('/etc/passwd', path.join(dir, 'app', 'passwd'))
    const result = (await (await call('POST', 'api/imports/folder', { path: dir })).json()) as ImportResult
    if (!result.ok || !('draft' in result)) throw new Error(result.ok ? '没有交给助手整理' : result.error)
    expect(result.draft).toMatchObject({ name: '深色粒子风_v1', source: dir, originals: { files: 2 } })
    expect(result.skipped).toEqual([
      { path: '.git/', reason: SKIP_GIT() },
      { path: 'app/passwd', reason: expect.stringContaining('链接') },
    ])
    expect(await (await call('POST', 'api/imports/folder', { path: 'relative/dir' })).json()).toMatchObject({
      ok: false,
      error: expect.stringContaining('完整路径'),
    })
    expect(await (await call('POST', 'api/imports/folder', { path: path.join(dir, 'nope') })).json()).toMatchObject({
      ok: false,
      error: expect.stringContaining('找不到文件夹'),
    })
  })

  it('名字不对、不是 zip、没有能导入的、太大的都不建', async () => {
    const { imported, call, library } = setup()
    expect(await imported(PACKAGE, '')).toEqual({ ok: false, error: '名字不能为空' })
    expect(await imported(Buffer.from('nope'))).toMatchObject({ ok: false })
    expect(await imported(makeZip([{ name: '/abs.txt', data: 'x' }]))).toMatchObject({
      ok: false,
      error: '压缩包里没有能导入的文件（跳过 1 个条目）',
    })
    const big = await call('POST', 'api/imports?name=a', new Uint8Array(1), { 'content-length': String(600_000_000) })
    expect(await big.json()).toEqual({ ok: false, error: PACKAGE_TOO_BIG() })
    expect(library.list()).toEqual([])
    expect(((await (await call('GET', 'api/styles')).json()) as StylesResponse).drafts).toEqual([])
  })
})

describe('资料和示例', () => {
  it('列出资料；取原文件不执行脚本、能按范围取；文本给解好的字', async () => {
    const { call, importedStyle } = setup()
    const result = await importedStyle(PACKAGE)
    const id = result.style.id
    const listed = (await (await call('GET', `api/styles/${id}/materials`)).json()) as { files: MaterialFile[] }
    expect(listed.files.map((file) => [file.path, file.kind])).toEqual([
      ['00_索引.md', 'markdown'],
      ['app/index.html', 'text'],
      ['assets/fonts/a.otf', 'font'],
      ['案例/参考图.png', 'image'],
    ])
    const html = await call('GET', `api/styles/${id}/materials/app/index.html`)
    expect(html.headers.get('content-type')).toBe('text/html')
    expect(html.headers.get('content-security-policy')).toBe('sandbox')
    const part = await call('GET', `api/styles/${id}/materials/${encodeURIComponent('00_索引.md')}`, undefined, {
      range: 'bytes=0-1',
    })
    expect(part.status).toBe(206)
    expect(part.headers.get('content-range')).toBe('bytes 0-1/22')
    const text = (await (
      await call('GET', `api/styles/${id}/materials/${encodeURIComponent('00_索引.md')}?text`)
    ).json()) as MaterialText
    expect(text).toEqual({ ok: true, text: '# 索引\n\n先读 02。', truncated: false })
    const font = (await (
      await call('GET', `api/styles/${id}/materials/assets/fonts/a.otf?text`)
    ).json()) as MaterialText
    expect(font.ok).toBe(false)
    expect((await call('GET', `api/styles/${id}/materials/..%2Fx.txt`)).status).toBe(404)
  })

  it('加示例只收图片、视频、音频；改说明和挂的节随保存一起；去掉示例', async () => {
    const { call, importedStyle } = setup()
    const result = await importedStyle(PACKAGE)
    const id = result.style.id
    const refused = (await (
      await call('POST', `api/styles/${id}/examples?version=1&name=a.txt`, new Uint8Array(PNG))
    ).json()) as StyleResult
    expect(refused).toMatchObject({ ok: false, reason: 'invalid' })
    const added = (await (
      await call(
        'POST',
        `api/styles/${id}/examples?version=1&name=${encodeURIComponent('截图.png')}`,
        new Uint8Array(PNG),
      )
    ).json()) as StyleResult
    if (!added.ok) throw new Error(added.error)
    const example = added.style.examples.at(-1)
    expect(example).toMatchObject({ name: '截图.png', kind: 'image', source: 'added' })
    const file = await call('GET', `api/styles/${id}/examples/${example?.id}`)
    expect(file.headers.get('content-type')).toBe('image/png')
    const saved = (await (
      await call('PUT', `api/styles/${id}`, {
        name: '深色粒子风',
        brand: false,
        sections: { look: '深底。' },
        examples: [{ id: example?.id, caption: '成片截图', section: 'look' }],
        version: 2,
      })
    ).json()) as StyleResult
    expect(saved).toMatchObject({ ok: true, style: { version: 3, look: '深底。', sectionExamples: { look: 1 } } })
    const dropped = (await (
      await call('DELETE', `api/styles/${id}/examples/${example?.id}?version=3`)
    ).json()) as StyleResult
    expect(dropped.ok && dropped.style.examples.length).toBe(1)
  })

  it('示例小图：好了给 WebP，还在做回 202，音频、做不了回 204', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'thumb-'))
    const file = path.join(dir, 'a.webp')
    writeFileSync(file, 'webp')
    let state: 'ready' | 'pending' | 'none' = 'pending'
    const asked: number[] = []
    const { call, importedStyle } = setup(undefined, undefined, (_hash, _kind, wanted) => {
      asked.push(wanted)
      return state === 'ready' ? { state, file, name: 'h-320' } : { state }
    })
    const id = (await importedStyle(PACKAGE)).style.id
    const added = (await (
      await call('POST', `api/styles/${id}/examples?version=1&name=a.png`, new Uint8Array(PNG))
    ).json()) as StyleResult
    if (!added.ok) throw new Error(added.error)
    const example = added.style.examples.at(-1)?.id
    const pending = await call('GET', `api/styles/${id}/examples/${example}/thumb?w=300`)
    expect(pending.status).toBe(202)
    expect(pending.headers.get('retry-after')).toBe('1')
    state = 'ready'
    const ready = await call('GET', `api/styles/${id}/examples/${example}/thumb?w=300`)
    expect(ready.status).toBe(200)
    expect(ready.headers.get('content-type')).toBe('image/webp')
    const etag = ready.headers.get('etag') ?? ''
    const again = await call('GET', `api/styles/${id}/examples/${example}/thumb?w=300`, undefined, {
      'if-none-match': etag,
    })
    expect(again.status).toBe(304)
    state = 'none'
    expect((await call('GET', `api/styles/${id}/examples/${example}/thumb?w=300`)).status).toBe(204)
    expect((await call('GET', `api/styles/${id}/examples/${example}/thumb`)).status).toBe(204)
    expect((await call('GET', `api/styles/${id}/examples/nope/thumb?w=300`)).status).toBe(404)
    expect(asked).toEqual([300, 300, 300, 300])
    rmSync(dir, { recursive: true, force: true })
  })
})
