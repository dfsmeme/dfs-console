import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { EDIT_FILE, type EditDoc, type EngineProject, StoryboardBrief, type ToolFileWrite } from '@dfs/contracts'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { shares } from './rough-cut.ts'
import { EditService } from './service.ts'
import { callEditTool, EDIT_LAYERS, GET_EDIT, START_EDIT } from './tools.ts'

const VOICE = `ast_${'0'.repeat(25)}1`
const SCREEN = `ast_${'0'.repeat(25)}2`
const SHOT = `ast_${'0'.repeat(25)}3`
const NAMES: Record<string, string> = { [VOICE]: 'voice.wav', [SCREEN]: 'screen.mp4', [SHOT]: 'shot.png' }
let repoDir: string
let project: EngineProject
let board: StoryboardBrief
let worktree: string | null

const panel = (id: string, lines: unknown[], materials: unknown[]) => ({
  id,
  name: '',
  lines,
  visual: '',
  materials,
  notes: '',
})

beforeEach(() => {
  repoDir = mkdtempSync(path.join(tmpdir(), 'edit-tools-'))
  project = { engine: 'web', dir: 'video' } as EngineProject
  worktree = null
  mkdirSync(path.join(repoDir, 'video/assets'), { recursive: true })
  page(repoDir)
  board = StoryboardBrief.parse({
    revision: 1,
    width: 1080,
    height: 1920,
    panels: [
      panel(
        'p1',
        [
          { id: 'l1', text: '第一句', take: { assetId: VOICE, start: 0, end: 2 } },
          { id: 'l2', text: '第二句', take: { assetId: VOICE, start: 2.5, end: 6.5 } },
        ],
        [
          { id: 'm1', what: '录屏', ref: { kind: 'asset', assetId: SCREEN }, segment: { start: 3, end: 5 } },
          { id: 'm2', what: '截图', ref: { kind: 'asset', assetId: SHOT } },
        ],
      ),
      panel('p2', [{ id: 'l3', text: '还没录的一句话啊' }], [{ id: 'm3', what: '结果数字' }]),
    ],
  })
})
afterEach(() => rmSync(repoDir, { recursive: true, force: true }))

const page = (root: string) => {
  mkdirSync(path.join(root, 'video'), { recursive: true })
  writeFileSync(
    path.join(root, 'video/index.html'),
    '<meta name="dfs-video" content="width=1080, height=1920, fps=30, duration=12">',
  )
}
const service = () =>
  new EditService({
    repoDir,
    project: () => project,
    worktree: async () => ({ ok: true, dir: worktree }),
    addAsset: async ({ assetId }) => {
      const file = `video/assets/${NAMES[assetId]}`
      writeFileSync(path.join(repoDir, file), 'x')
      return { ok: true, path: file, added: true, pulled: true }
    },
    board: async () => board,
    probe: async (file) => ({
      duration: 10,
      width: 1,
      height: 1,
      fps: 30,
      videoCodec: null,
      audioCodec: null,
      hasVideo: !file.endsWith('.wav'),
      hasAudio: true,
    }),
  })
const call = (name: string, args: unknown = {}, writes?: ToolFileWrite[]) =>
  callEditTool(service(), name, args, { threadId: 'thr_a', writes })
const textOf = (result: CallToolResult) => (result.content[0] as { text: string }).text
const revisionOf = (result: CallToolResult) => /revision"?: ?"?([a-z0-9]+)/.exec(textOf(result))?.[1] ?? ''
const doc = (root = repoDir) => JSON.parse(readFileSync(path.join(root, 'video', EDIT_FILE), 'utf8')) as EditDoc

describe('按分镜铺初剪', () => {
  it('时间按录音段接起来，素材不够长的让给别的，缺的列出来', async () => {
    const writes: ToolFileWrite[] = []
    const result = await call(START_EDIT, {}, writes)
    expect(result.isError).toBeUndefined()
    expect(
      doc().layers.map((layer) => [layer.kind, layer.start, layer.duration, 'from' in layer ? layer.from : null]),
    ).toEqual([
      ['video', 0, 2, 3],
      ['image', 2, 4, null],
      ['audio', 0, 2, 0],
      ['audio', 2, 4, 2.5],
    ])
    expect(readFileSync(path.join(repoDir, 'video/index.html'), 'utf8')).toContain('duration=7.8')
    expect(textOf(result)).toContain('结果数字')
    expect(textOf(result)).toContain('还没录的一句话啊')
    expect(writes.map((write) => write.path).sort()).toEqual(['video/edit.json', 'video/index.html'])
    expect(textOf(await call(START_EDIT))).toContain('已经有图层')
  })

  it('要字幕时每句一层', async () => {
    await call(START_EDIT, { captions: true })
    expect(doc().layers.filter(({ kind }) => kind === 'text')).toHaveLength(3)
  })

  it('短素材用满，剩下的平分', () => {
    expect(shares(10, [2, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY])).toEqual([2, 4, 4])
    expect(shares(10, [2, 3])).toEqual([2, 3])
  })
})

describe('改图层', () => {
  const motion = {
    id: 'n',
    kind: 'motion',
    start: 1,
    duration: 2,
    module: 'number.js',
    controls: [
      { key: 'size', label: '字号', type: 'number', min: 10, max: 300, default: 100 },
      { key: 'color', label: '颜色', type: 'color', default: '#ffffff' },
    ],
    params: { size: 120 },
  }
  const put = async (layer: object, revision?: string) =>
    call(EDIT_LAYERS, { revision: revision ?? revisionOf(await call(GET_EDIT)), ops: [{ op: 'put', layer }] })

  it('改动效的一个参数不动别的，手改过的留着；去掉的控件不留旧值', async () => {
    writeFileSync(path.join(repoDir, 'video/number.js'), 'export const render = () => {}')
    expect((await put(motion)).isError).toBeUndefined()
    await put({ id: 'n', params: { color: '#ff0000' } })
    expect(doc().layers[0]).toMatchObject({ start: 1, params: { size: 120, color: '#ff0000' } })
    await put({ id: 'n', controls: [motion.controls[1]] })
    expect(doc().layers[0]).toMatchObject({ params: { color: '#ff0000' } })
    const wrong = await put({ id: 'n', params: { color: 'red' } })
    expect(wrong.isError).toBe(true)
  })

  it('模块或素材不在工程里不写', async () => {
    const result = await put(motion)
    expect(textOf(result)).toContain('number.js')
    expect((await call(GET_EDIT)).isError).toBeUndefined()
    expect(revisionOf(await call(GET_EDIT))).toBe('none')
  })

  it('按读到的版本改，切开、移层、整体后挪；有一个不对都不写', async () => {
    const words = (id: string, start: number) => ({ id, kind: 'text', start, duration: 2, text: id })
    const first = await put(words('a', 0))
    await put(words('b', 2))
    expect(textOf(await put(words('c', 4), revisionOf(first)))).toContain('重新读取')
    const run = async (ops: unknown[]) => call(EDIT_LAYERS, { revision: revisionOf(await call(GET_EDIT)), ops })
    await run([
      { op: 'split', id: 'a', at: 0.5, new_id: 'a2' },
      { op: 'shift', from: 2, by: 1 },
      { op: 'move', id: 'b', above: null },
    ])
    const now = doc().layers.map(({ id, start, duration }) => [id, start, duration])
    expect(now).toEqual([
      ['b', 3, 2],
      ['a', 0, 0.5],
      ['a2', 0.5, 1.5],
    ])
    const failed = await run([
      { op: 'remove', ids: ['a'] },
      { op: 'split', id: 'b', at: 9, new_id: 'x' },
    ])
    expect(textOf(failed)).toContain('第 2 个')
    expect(doc().layers).toHaveLength(3)
    const wrong = textOf(
      await run([
        { op: 'put', layer: { id: 'n 1', kind: 'text', start: 0, duration: 1, text: 'n' } },
        { op: 'put', layer: { id: 'n-2', kind: 'text', start: 0, duration: 1, text: 'n' } },
        { op: 'remove', id: 'gone' },
      ]),
    )
    expect(wrong).toContain('有 2 个改动不对')
    expect(wrong).toMatch(/第 1 个改动：[\s\S]*第 3 个改动：/)
    expect(doc().layers).toHaveLength(3)
    await run([{ op: 'remove', id: 'a2' }])
    expect(doc().layers.map(({ id }) => id)).toEqual(['b', 'a'])
  })

  it('会话在工作树里时改工作树那一份；别的引擎说明用不了', async () => {
    worktree = path.join(repoDir, 'tree')
    page(worktree)
    await put({ id: 'a', kind: 'text', start: 0, duration: 1, text: 'a' })
    expect(doc(worktree).layers).toHaveLength(1)
    expect(() => doc()).toThrow()
    project = { engine: 'remotion', dir: 'video' } as EngineProject
    expect(textOf(await call(GET_EDIT))).toContain('只有网页工程')
  })
})
