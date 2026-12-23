import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dayOf } from '../../shared/publishing.ts'
import type { RenderRecord } from '../../shared/renders.ts'
import type { HostClient } from '../host-client.ts'
import { fitCover, readAgentImage } from './cover-image.ts'
import { filmFrames, readTopicBrief } from './evidence.ts'
import { PublishingStore } from './store.ts'
import { callPublishingTool, PUBLISHING_CONTEXT, type PublishingTools, SAVE_COVER, SAVE_PUBLISHING } from './tools.ts'

const PROJECT = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
const NOW = new Date(2026, 11, 23, 12).getTime()
const DAY = 86_400_000

let root: string
let repo: string
let changed: string[]
let store: PublishingStore
let records: RenderRecord[]

const record = (round: number, width: number, height: number, result = 'done') =>
  ({
    id: `rnd_${round}`,
    round,
    name: `demo_r${round}`,
    note: '',
    result,
    media: { duration: 3, width, height, fps: 30, size: 1000, lufs: null, truePeak: null },
  }) as unknown as RenderRecord

function image(width: number, height: number, name = `${width}x${height}.png`, dir = repo) {
  const file = path.join(dir, name)
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    `color=red:s=${width}x${height}`,
    '-frames:v',
    '1',
    file,
  ])
  return file
}

const hashOf = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex')

function sizeOf(file: string) {
  const bytes = readFileSync(file)
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'dfs-publishing-')))
  repo = path.join(root, 'repo')
  mkdirSync(repo)
  changed = []
  records = [record(3, 1080, 1920, 'failed'), record(2, 1080, 1920), record(1, 1920, 1080)]
  store = new PublishingStore({
    renders: {
      load: async () => {},
      state: () => ({ records }) as never,
      publishingDir: (id) => (records.some((entry) => entry.id === id) ? path.join(root, 'data', id) : null),
    },
    onChange: (id) => changed.push(id),
    now: () => NOW,
  })
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const notGenerated = async () => false

function tools(patch: Partial<PublishingTools> = {}): PublishingTools {
  return {
    store,
    image: (file) => readAgentImage(repo, file, notGenerated),
    evidence: async () => ({ topic: { brief: null, problem: null }, lines: [], frames: [] }),
    now: () => NOW,
    ...patch,
  }
}

const call = (name: string, args: unknown, given = tools(), thread: string | null = null) =>
  callPublishingTool(given, name, args, PROJECT, thread)
const textOf = (result: CallToolResult) =>
  result.content.map((part) => (part.type === 'text' ? part.text : `[${part.type}]`)).join('\n')
const viewOf = async (id: string) => {
  const answer = await store.view(id)
  if (!answer.ok) throw new Error(answer.error)
  return answer.publishing
}
const ideas = (count: number, prefix = '标题') =>
  Array.from({ length: count }, (_, at) => ({ title: `${prefix} ${at}`, copy: '文案', tags: ['#AI工具', 'AI工具'] }))
const activity = (patch: Record<string, unknown> = {}) => ({
  platform: 'TikTok',
  name: '创作者计划',
  detail: '发布原创视频',
  url: 'https://www.tiktok.com/creators',
  evidence: 'Applications are open',
  checked_at: '2026-12-23',
  ...patch,
})

describe('封面', () => {
  it('竖屏成片要 3:4 和 4:3，横屏另要 16:9，存成标准尺寸', async () => {
    expect((await viewOf('rnd_2')).ratios).toEqual(['3:4', '4:3'])
    expect((await viewOf('rnd_1')).ratios).toEqual(['3:4', '4:3', '16:9'])
    const saved = await call(SAVE_COVER, { ratio: '3:4', image_path: image(1086, 1448) })
    expect(saved.isError).toBeFalsy()
    expect(textOf(saved)).toContain('还缺：4:3')
    expect(textOf(saved)).toContain('不是 Codex 原生生图')
    const [cover] = (await viewOf('rnd_2')).covers
    expect(cover).toMatchObject({ ratio: '3:4', source: 'file', by: 'agent', from: null })
    expect(sizeOf((await store.coverFile('rnd_2', cover?.id ?? '')) ?? '')).toEqual([1080, 1440])
    expect(changed).toEqual(['rnd_2'])
    expect((await viewOf('rnd_1')).covers).toEqual([])
  })

  it('其他比例必须以本次成片的 3:4 为底图，不需要的比例和相差太大的图不收', async () => {
    const wide = image(1440, 1080)
    expect(textOf(await call(SAVE_COVER, { ratio: '4:3', image_path: wide }))).toContain('底图')
    expect(textOf(await call(SAVE_COVER, { ratio: '4:3', image_path: wide, from: 'cov_x' }))).toContain('底图')
    expect(textOf(await call(SAVE_COVER, { ratio: '3:4', image_path: wide }))).toContain('相差过大')
    expect(textOf(await call(SAVE_COVER, { ratio: '3:4', image_path: image(300, 400) }))).toContain('模糊')
    expect(textOf(await call(SAVE_COVER, { ratio: '16:9', image_path: image(1920, 1080) }))).toContain('不需要')
    await call(SAVE_COVER, { ratio: '3:4', image_path: image(1080, 1440) })
    const master = (await viewOf('rnd_2')).covers[0]?.id
    const derived = await call(SAVE_COVER, { ratio: '4:3', image_path: wide, from: master })
    expect(derived.isError).toBeFalsy()
    expect((await viewOf('rnd_2')).covers[1]).toMatchObject({ ratio: '4:3', from: master })
    expect((await viewOf('rnd_2')).covers).toHaveLength(2)
  })

  it('负责人选定以后，助手的新版不抢；删掉选用的换成剩下最新的', async () => {
    const file = image(1080, 1440)
    for (let at = 0; at < 2; at++) await call(SAVE_COVER, { ratio: '3:4', image_path: file })
    const [first, second] = (await viewOf('rnd_2')).covers.map((cover) => cover.id) as [string, string]
    expect((await viewOf('rnd_2')).selected['3:4']).toEqual({ id: second, by: 'agent' })
    await store.change('rnd_2', { type: 'select-cover', id: first })
    expect(textOf(await call(SAVE_COVER, { ratio: '3:4', image_path: file }))).toContain('没有自动换上')
    expect((await viewOf('rnd_2')).selected['3:4']).toEqual({ id: first, by: 'owner' })
    const gone = (await store.coverFile('rnd_2', first)) ?? ''
    await store.change('rnd_2', { type: 'delete-cover', id: first })
    expect(existsSync(gone)).toBe(false)
    const after = await viewOf('rnd_2')
    expect(after.selected['3:4']?.id).toBe(after.covers.at(-1)?.id)
    expect(await store.change('rnd_2', { type: 'delete-cover', id: first })).toMatchObject({ ok: false })
  })

  it('项目外只收本项目会话生成的图，来源按工作台的生图记录认', async () => {
    const generated = path.join(root, 'codex', 'generated_images', 'thread-1')
    mkdirSync(generated, { recursive: true })
    const native = image(1080, 1440, 'exec-1.png', generated)
    const generatedHere = async (hash: string) => hash === hashOf(native)
    expect(await readAgentImage(repo, native, generatedHere)).toMatchObject({ ok: true, source: 'codex' })
    expect(await readAgentImage(repo, native, notGenerated)).toMatchObject({ ok: false })
    const offline = () => Promise.reject(new Error('offline'))
    expect(await readAgentImage(repo, native, offline)).toMatchObject({ ok: false })
    copyFileSync(native, path.join(repo, 'cover.png'))
    expect(await readAgentImage(repo, 'cover.png', generatedHere)).toMatchObject({ source: 'codex' })
    expect(await readAgentImage(repo, 'cover.png', offline)).toMatchObject({ source: 'file' })
    const inner = path.join(repo, 'generated_images', 'thread-1')
    mkdirSync(inner, { recursive: true })
    expect(await readAgentImage(repo, image(108, 144, 'exec-1.png', inner), notGenerated)).toMatchObject({
      source: 'file',
    })
    const secret = image(108, 144, 'secret.png', root)
    expect(await readAgentImage(repo, secret, async () => true)).toMatchObject({ ok: false })
    expect(await readAgentImage(repo, '../secret.png', async () => true)).toMatchObject({ ok: false })
    linkSync(secret, path.join(repo, 'hard.png'))
    expect(await readAgentImage(repo, 'hard.png', async () => true)).toMatchObject({ ok: false })
    writeFileSync(path.join(repo, 'list.png'), '#EXTM3U\nfile:///etc/passwd')
    expect(textOf(await call(SAVE_COVER, { ratio: '3:4', image_path: 'list.png' }))).toContain('仅支持')
  })
})

describe('手机竖拍的照片', () => {
  it('按显示的方向判断比例', async () => {
    const jpeg = readFileSync(image(1440, 1080, 'photo.jpg'))
    const exif = Buffer.from('45786966000049492a0008000000010012010300010000000600000000000000', 'hex')
    const length = Buffer.alloc(2)
    length.writeUInt16BE(exif.length + 2)
    const turned = Buffer.concat([jpeg.subarray(0, 2), Buffer.from('ffe1', 'hex'), length, exif, jpeg.subarray(2)])
    expect(await fitCover(turned, '4:3')).toMatchObject({ ok: false })
    expect(await fitCover(turned, '3:4')).toMatchObject({ ok: true })
    expect(await fitCover(jpeg, '4:3')).toMatchObject({ ok: true })
  })
})

describe('发布备选和活动', () => {
  it('至少 10 组、标题不重复；重存时保留选用和改过的', async () => {
    expect((await call(SAVE_PUBLISHING, { ideas: ideas(9) })).isError).toBe(true)
    expect((await call(SAVE_PUBLISHING, { ideas: [...ideas(9), ...ideas(1)] })).isError).toBe(true)
    expect((await call(SAVE_PUBLISHING, { ideas: ideas(10) })).isError).toBeFalsy()
    const first = (await viewOf('rnd_2')).ideas
    expect(first).toHaveLength(10)
    expect(first[0]?.tags).toEqual(['AI工具'])
    await store.change('rnd_2', { type: 'pick-idea', id: first[3]?.id ?? '' })
    const text = { title: '我改的', copy: '新文案', tags: ['实测'] }
    await store.change('rnd_2', { type: 'edit-idea', id: first[5]?.id ?? '', text })
    await call(SAVE_PUBLISHING, { ideas: ideas(10, '新题') })
    const after = await viewOf('rnd_2')
    expect(after.ideas.map((idea) => idea.title).slice(0, 3)).toEqual(['标题 3', '我改的', '新题 0'])
    expect(after.ideas).toHaveLength(12)
    expect(after.picked).toBe(first[3]?.id)
  })

  it('活动要有来源和核对日期，截止、日期不合理的不收；不影响备选', async () => {
    await call(SAVE_PUBLISHING, { ideas: ideas(10) })
    for (const bad of [
      { url: 'javascript:alert(1)' },
      { url: '' },
      { evidence: ' ' },
      { checked_at: dayOf(NOW + DAY) },
      { ends: dayOf(NOW - DAY) },
      { starts: '2027-02-01', ends: '2027-01-01' },
      { ends: '2027-02-31' },
    ])
      expect((await call(SAVE_PUBLISHING, { activities: [activity(bad)] })).isError).toBe(true)
    const saved = await call(SAVE_PUBLISHING, { activities: [activity({ ends: '2026-12-31', tags: ['#创作'] })] })
    expect(saved.isError).toBeFalsy()
    const view = await viewOf('rnd_2')
    expect(view.activities).toMatchObject([{ ends: '2026-12-31', starts: null, tags: ['创作'] }])
    expect(view.ideas).toHaveLength(10)
  })

  it('同时写不丢，记录损坏时不覆盖', async () => {
    await Promise.all([
      store.save('rnd_2', { ideas: ideas(10) }),
      call(SAVE_PUBLISHING, { activities: [activity()] }),
      call(SAVE_COVER, { ratio: '3:4', image_path: image(1080, 1440) }),
    ])
    const view = await viewOf('rnd_2')
    expect([view.ideas.length, view.activities.length, view.covers.length]).toEqual([10, 1, 1])
    const file = path.join(root, 'data', 'rnd_2', 'publishing.json')
    writeFileSync(file, '{broken')
    expect((await call(SAVE_PUBLISHING, { ideas: ideas(10) })).isError).toBe(true)
    expect(readFileSync(file, 'utf8')).toBe('{broken')
  })
})

describe('成片依据', () => {
  it('给成片画面、商单和口播稿；远程会话、没有成片时拒绝', async () => {
    const film = path.join(root, 'film.mp4')
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=180x320:d=3', '-pix_fmt', 'yuv420p', film])
    const target = records[1] as RenderRecord
    const grabFrames = () => filmFrames(film, target, path.join(root, 'data', target.id))
    const [frames, again] = await Promise.all([grabFrames(), grabFrames()])
    expect(again).toHaveLength(6)
    expect(frames.map((frame) => frame.seconds)).toEqual([0.25, 0.75, 1.25, 1.75, 2.25, 2.75])
    const evidence: PublishingTools['evidence'] = async () => ({
      topic: { brief: null, problem: 'HTTP 404' },
      lines: ['第一句'],
      frames,
    })
    const result = await call(PUBLISHING_CONTEXT, {}, tools({ evidence }))
    expect(textOf(result)).toContain('第 2 轮成片')
    expect(textOf(result)).toContain('读不到选题和商单（HTTP 404）')
    expect(textOf(result)).toContain('第一句')
    expect(result.content.filter((part) => part.type === 'image')).toHaveLength(6)
    expect((await call(PUBLISHING_CONTEXT, { round: 9 })).isError).toBe(true)
    expect((await call(PUBLISHING_CONTEXT, {}, tools(), 'remote:peer:1')).isError).toBe(true)
    records = [record(3, 1080, 1920, 'failed')]
    expect(textOf(await call(PUBLISHING_CONTEXT, {}))).toContain('还没有出好的成片')
  })

  it('只收当前项目的简报，选题插件不可用时照常返回', async () => {
    const outline = {
      id: 'o1',
      title: '大纲',
      hook: '开头',
      sections: [
        { point: 'a', evidence: 'b' },
        { point: 'c', evidence: 'd' },
      ],
      ending: '尾',
    }
    const brief = { projectId: PROJECT, title: 'AI 工具实测', brief: '突出离线处理', outline, materials: [] }
    const json = vi.fn(async () => ({ brief }) as unknown)
    const host = { json } as unknown as HostClient
    expect(await readTopicBrief(host, PROJECT)).toEqual({ brief, problem: null })
    expect(await readTopicBrief(host, 'prj_01ARYZ6S41TSV4RRFFQ69G5FAX')).toEqual({ brief: null, problem: null })
    json.mockResolvedValueOnce({ brief: null })
    expect(await readTopicBrief(host, PROJECT)).toEqual({ brief: null, problem: null })
    json.mockRejectedValueOnce(new Error('HTTP 404'))
    expect(await readTopicBrief(host, PROJECT)).toEqual({ brief: null, problem: 'HTTP 404' })
    expect(await readTopicBrief(null, PROJECT)).toEqual({ brief: null, problem: null })
  })

  it('资料里排在后面的实测结果要给到助手，太长时写明没显示完', async () => {
    const outline = { id: 'otl_1', title: '题', hook: '头', sections: [], ending: '尾' }
    const recorded = `${'结'.repeat(500)}\n实测结果：未达成\n1. [0:02] 点导出 → 没有反应`
    const context = async (texts: string[]) => {
      const materials = texts.map((text) => ({ kind: 'recording', text }))
      const brief = { projectId: PROJECT, title: '题', brief: '', outline, materials } as never
      const evidence = async () => ({ topic: { brief, problem: null }, lines: [], frames: [] })
      return textOf(await call(PUBLISHING_CONTEXT, {}, tools({ evidence })))
    }
    const whole = await context([recorded])
    expect(whole).toContain('实测结果：未达成')
    expect(whole).toContain('没有反应')
    expect(whole).not.toContain('没显示完')
    const long = await context(['长'.repeat(5000), recorded])
    expect(long).not.toContain('长'.repeat(1501))
    expect(long).toContain('没显示完')
    expect(long).toContain('实测结果：未达成')
  })
})
