import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { EditLayerInput } from '@dfs/contracts'
import { EditDoc } from '@dfs/contracts'
import { filmBrowser, findOnPath } from '@dfs/plugin-server/render-browser'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { EditSnapshot } from '../edit/service.ts'
import { loadEdit } from '../edit/store.ts'
import { type BuildOptions, JianyingProblem } from './build.ts'
import { DRAFT_CONTENT } from './draft.ts'
import { localDraftRoot } from './folder.ts'
import { JianyingExports } from './manager.ts'
import { jianyingRoutes } from './routes.ts'
import { callJianyingTool } from './tools.ts'

let root: string
let drafts: string
let exports: JianyingExports | null

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'jianying-'))
  drafts = path.join(root, 'drafts')
  mkdirSync(drafts)
  mkdirSync(path.join(root, 'video'))
  exports = null
})
afterEach(async () => {
  await exports?.close()
  rmSync(root, { recursive: true, force: true })
})

const TITLE: EditLayerInput = { kind: 'text', id: 't', start: 0, duration: 1, text: '你好' }
const snapshot = async (layers: EditLayerInput[]): Promise<EditSnapshot> => {
  const engineDir = path.join(root, 'video')
  return {
    place: { engineDir, repoDir: root, worktree: null, project: { engine: 'web', dir: 'video' } as never },
    doc: EditDoc.parse({ version: 1, layers }),
    revision: (await loadEdit(engineDir)).revision,
    video: { width: 160, height: 90, fps: 10, duration: 2 },
  }
}
const draw = async ({ stage }: BuildOptions) => {
  writeFileSync(path.join(stage, DRAFT_CONTENT), '{}')
  return ['留意这个']
}
const open = (
  rest: Partial<ConstructorParameters<typeof JianyingExports>[0]> = {},
  layers: EditLayerInput[] = [TITLE],
) => {
  exports = new JianyingExports({
    edit: { read: () => snapshot(layers) },
    workDir: path.join(root, 'work'),
    title: async () => '实测/一',
    log: () => {},
    localRoot: async () => drafts,
    build: draw,
    now: () => new Date(2026, 11, 23, 9, 5).getTime(),
    ...rest,
  })
  return exports
}

describe('导出到草稿目录', () => {
  it('放进去的名字不占已有的，再导一次也不覆盖', async () => {
    const manager = open()
    for (const name of ['实测_一 1223-0905', '实测_一 1223-0905 (2)']) {
      expect(await manager.start({ target: 'folder' })).toMatchObject({ ok: true })
      expect((await manager.settle(5000)).last).toMatchObject({ state: 'done', name, notes: ['留意这个'] })
      expect(existsSync(path.join(drafts, name, DRAFT_CONTENT))).toBe(true)
    }
    expect(readdirSync(drafts)).toHaveLength(2)
  })

  it('做到一半失败或停下，草稿目录和临时目录都不留东西', async () => {
    const failing = open({
      build: async (options) => {
        await draw(options)
        throw new JianyingProblem('坏了')
      },
    })
    await failing.start({ target: 'folder' })
    expect((await failing.settle(5000)).last).toMatchObject({ state: 'failed', error: '坏了' })
    let building = () => {}
    const started = new Promise<void>((resolve) => {
      building = resolve
    })
    const slow = open({
      build: async (options) => {
        await draw(options)
        building()
        await new Promise((resolve) => options.signal.addEventListener('abort', resolve))
        return []
      },
    })
    await slow.start({ target: 'folder' })
    expect(await slow.start({ target: 'folder' })).toMatchObject({ ok: false })
    await started
    slow.cancel()
    expect((await slow.settle(5000)).last).toMatchObject({ state: 'canceled', error: null })
    expect(readdirSync(drafts)).toEqual([])
    expect(readdirSync(path.join(root, 'work'))).toEqual([])
  })

  it('没有图层、没装剪映、路径不完整都说明原因', async () => {
    expect(await open({}, []).start({ target: 'folder' })).toMatchObject({ ok: false })
    const away = open({ localRoot: async () => null })
    expect(await away.start({ target: 'folder' })).toMatchObject({ ok: false })
    expect(await away.start({ target: 'zip', root: '~/drafts' })).toMatchObject({ ok: false })
    expect((await away.state()).active).toBeNull()
  })

  it('只认剪映自己的草稿目录', async () => {
    const real = path.join(root, 'Movies/JianyingPro/User Data/Projects/com.lveditor.draft')
    expect(await localDraftRoot('darwin', {}, root)).toBeNull()
    mkdirSync(real, { recursive: true })
    expect(await localDraftRoot('darwin', {}, root)).toBe(real)
    expect(await localDraftRoot('linux', {}, root)).toBeNull()
  })
})

describe('下载和助手', () => {
  it('压缩包带着整个工程文件夹，再开始一次后旧地址失效', async () => {
    const manager = open()
    const app = jianyingRoutes(manager)
    const post = async (body: object) => (await app.request('/', { method: 'POST', body: JSON.stringify(body) })).json()
    expect(await post({ target: 'zip' })).toMatchObject({ ok: false })
    expect(await post({ target: 'zip', root: 'C:\\d' })).toMatchObject({ ok: true })
    const { last } = await manager.settle(5000)
    const res = await app.request(`/zip/${last?.id}`)
    const bytes = Buffer.from(await res.arrayBuffer())
    expect(res.headers.get('content-length')).toBe(String(bytes.length))
    expect(bytes.includes(Buffer.from(`实测_一 1223-0905/${DRAFT_CONTENT}`))).toBe(true)
    expect(readdirSync(drafts)).toEqual([])
    await post({ target: 'zip', root: 'C:\\d' })
    await manager.settle(5000)
    expect((await app.request(`/zip/${last?.id}`)).status).toBe(404)
  })

  it('助手导出等到做完，说明放在哪、要留意什么；参数不对就拒绝', async () => {
    const manager = open()
    const done = await callJianyingTool(manager, {}, null)
    expect(done.isError).toBeUndefined()
    expect(JSON.stringify(done.content)).toContain('留意这个')
    expect((await callJianyingTool(manager, { action: 'delete' }, null)).isError).toBe(true)
    expect((await callJianyingTool(manager, { draft_root: 'x' }, null)).isError).toBe(true)
  })
})

describe.runIf(Boolean(filmBrowser() && findOnPath('ffmpeg')))('真的转一次', () => {
  it('动效转成带透明通道的视频，底图不动时是一张图，文字留着能改', async () => {
    const page = (body: string) =>
      writeFileSync(
        path.join(root, 'video/index.html'),
        `<!doctype html><html><head><meta name="dfs-video" content="width=160, height=90, fps=10, duration=2"></head><body style="margin:0;background:#00f">${body}</body></html>`,
      )
    page('<script>window.dfsVideo = { seek() {} }</script>')
    writeFileSync(
      path.join(root, 'video/dot.js'),
      `export function render({ el, progress }) { el.innerHTML = '<i style="position:absolute;width:20px;height:20px;background:red;left:' + progress * 50 + 'px"></i>' }`,
    )
    const motion: EditLayerInput = {
      ...{ kind: 'motion', id: 'm', name: '圆点', start: 0.5, duration: 1, module: 'dot.js' },
      box: { x: 0, y: 0, width: 160, height: 90 },
    } as EditLayerInput
    const layers = [motion, TITLE]
    writeFileSync(path.join(root, 'video/edit.json'), JSON.stringify({ version: 1, layers }))
    const manager = open({ build: undefined }, layers)
    await manager.start({ target: 'folder' })
    const { last } = await manager.settle(30_000)
    expect(last).toMatchObject({ state: 'done' })
    const dir = path.join(drafts, last?.name ?? '')
    const content = JSON.parse(readFileSync(path.join(dir, DRAFT_CONTENT), 'utf8'))
    const [base, moving] = content.materials.videos
    expect(base).toMatchObject({ type: 'photo', width: 160 })
    expect(moving).toMatchObject({ type: 'video', duration: 1_000_000 })
    expect(existsSync(moving.path)).toBe(true)
    const { spawnSync } = await import('node:child_process')
    const alpha = spawnSync('ffmpeg', [
      ...['-v', 'error', '-i', moving.path, '-frames:v', '1', '-vf', 'format=rgba,crop=1:1:100:60'],
      ...['-f', 'rawvideo', '-'],
    ])
    expect(alpha.stdout[3]).toBe(0)
    expect(content.materials.texts).toHaveLength(1)
  }, 40_000)
})
