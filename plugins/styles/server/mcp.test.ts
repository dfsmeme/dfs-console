import { mkdirSync, readFileSync as read, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CARD_META_KEY, STYLE_LOOK } from '@dfs/contracts'
import { afterEach, describe, expect, it } from 'vitest'
import type { Stage, StyleProposal } from '../shared/api.ts'
import { proposalWords } from '../shared/proposals.ts'
import { FINISH_CURATION, GET_CURATION, REMOVE_MATERIAL, UPDATE_DRAFT, WRITE_MATERIAL } from './curation-tools.ts'
import {
  FINISH_EFFECT,
  GET_EFFECT,
  GET_EFFECT_DRAFT,
  GRAB_EFFECT_FRAMES,
  LIST_EFFECTS,
  READ_EFFECT_FILE,
  READ_EFFECT_ORIGINAL,
  REMOVE_EFFECT_FILE,
  SAVE_AS_EFFECT,
  UPDATE_EFFECT_DRAFT,
  WRITE_EFFECT_FILE,
} from './effects/tools.ts'
import {
  CHECK_NOTE,
  COMPARE_VERSIONS,
  COPY_MATERIAL,
  CREATE_STYLE,
  callTool,
  createMcpHandler,
  GET_STYLE,
  GET_USAGE,
  LIST_MATERIALS,
  LIST_STYLES,
  LIST_VERSIONS,
  LOOK_IMAGES_NOTE,
  MCP_INSTRUCTIONS,
  type McpDeps,
  PAGE_CHARS,
  READ_MATERIAL,
  styleLink,
  TIER_LEAD,
  toolsFor,
  UPDATE_STYLE,
  USAGE_EMPTY,
  VIEW_EXAMPLE,
} from './mcp.ts'
import { LIST_STYLE_PROPOSALS, PROPOSE_STYLE_CHANGES } from './proposal-tools.ts'
import { JPEG, PNG, recurate, testLibrary } from './testing.ts'

let lib: ReturnType<typeof testLibrary> | null = null

afterEach(() => {
  lib?.cleanup()
  lib = null
})

const STAGES: Stage[] = [
  { id: 'rough', name: '拆粗分镜', summary: '照文案拆', pluginName: '分镜' },
  { id: 'render', name: '出片', summary: '出成片', pluginName: '剪辑' },
]

function setup() {
  lib = testLibrary()
  const { library, blobs, dir, drafts } = lib
  const project = path.join(dir, 'project')
  mkdirSync(project)
  writeFileSync(path.join(project, 'out.mp4'), 'video')
  const frame = path.join(dir, 'frame.jpg')
  writeFileSync(frame, JPEG)
  const put = (data: Buffer | string) => blobs.putBytes(Buffer.from(data))
  const long = put('长'.repeat(PAGE_CHARS + 10))
  const md = put('# 索引')
  const png = put(PNG)
  const mp4 = put('video')
  const wav = put('audio')
  const font = put('FONT')
  const made = library.add({
    name: '深色粒子风',
    brand: false,
    sections: {},
    cover: null,
    materials: [
      { path: '00_索引.md', hash: md.hash, size: md.size, kind: 'markdown' },
      { path: '风格与动效系统_v1.md', hash: long.hash, size: long.size, kind: 'markdown' },
      { path: '案例/参考图.png', hash: png.hash, size: png.size, kind: 'image' },
      { path: '案例/成片.mp4', hash: mp4.hash, size: mp4.size, kind: 'video' },
      { path: 'assets/audio/vo.wav', hash: wav.hash, size: wav.size, kind: 'audio' },
      { path: 'assets/fonts/a.otf', hash: font.hash, size: font.size, kind: 'font' },
      { path: 'assets/fonts/b.otf', hash: font.hash, size: font.size, kind: 'font' },
    ],
    examples: [
      { kind: 'image', source: 'materials', name: '案例/参考图.png', blob: png.hash, size: png.size },
      { kind: 'video', source: 'materials', name: '案例/成片.mp4', blob: mp4.hash, size: mp4.size },
    ],
  })
  if (!made.ok) throw new Error(made.error)
  const deps: McpDeps = {
    library,
    drafts,
    media: {
      probe: async () => ({ duration: 20.4, width: 1920, height: 1080 }),
      frames: async () => [
        { at: 0, file: frame },
        { at: 4.5, file: frame },
      ],
      agentImage: async (hash, type) => ({ bytes: blobs.read(hash) ?? Buffer.alloc(0), mimeType: type }),
      stillOfFile: async (_file, at) => (at >= 100 ? null : JPEG),
    },
    stages: { list: async () => ({ stages: STAGES, error: null }) },
    projects: { dirOf: async () => project },
    origins: {
      threadTitle: async () => '做 004',
      projectName: async () => '004 粒子',
      snapshot: async (_project, shot) =>
        shot === 's1'
          ? { ok: true, bytes: PNG, mimeType: 'image/png' }
          : { ok: false, error: `分镜表中不存在镜头 ${shot}` },
    },
  }
  const call = async (name: string, args: unknown = {}, projectId: string | null = 'prj_x') => {
    const result = await callTool(deps, name, args, { projectId, threadId: 'thr_1', turnId: 'turn_1' })
    const first = result.content[0]
    const text = first?.type === 'text' ? first.text : ''
    return { failed: result.isError === true, text, json: () => JSON.parse(text), result }
  }
  return { call, style: made.style, project, library, drafts, blobs }
}

const EFFECT_CURATION_TOOLS = [
  GET_EFFECT_DRAFT,
  READ_EFFECT_ORIGINAL,
  READ_EFFECT_FILE,
  WRITE_EFFECT_FILE,
  REMOVE_EFFECT_FILE,
  UPDATE_EFFECT_DRAFT,
  GRAB_EFFECT_FRAMES,
  FINISH_EFFECT,
]

describe('整理工具的场合', () => {
  it('五个整理风格的工具标了 curation、八个整理效果的工具标了 effect-curation，别的不标', () => {
    const tagged = toolsFor()
      .filter((tool) => tool._meta?.['dfs/audience'])
      .map((tool) => [tool.name, tool._meta?.['dfs/audience']])
    expect(tagged).toEqual([
      ...[GET_CURATION, WRITE_MATERIAL, REMOVE_MATERIAL, UPDATE_DRAFT, FINISH_CURATION].map((name) => [
        name,
        'curation',
      ]),
      ...EFFECT_CURATION_TOOLS.map((name) => [name, 'effect-curation']),
    ])
    expect(MCP_INSTRUCTIONS()).not.toContain(GET_CURATION)
    expect(MCP_INSTRUCTIONS()).not.toContain('效果')
  })

  it('普通对话固定多存成效果、列出效果、读一条效果，说明里不带效果库的条目和条数', () => {
    const plain = toolsFor().filter((tool) => !tool._meta?.['dfs/audience'])
    const effect = plain.filter((tool) => tool.name.includes('effect'))
    expect(effect.map((tool) => tool.name)).toEqual([SAVE_AS_EFFECT, LIST_EFFECTS, GET_EFFECT])
    expect(effect[0]?.description).toContain('只在负责人明说')
    expect(effect[1]?.description).toContain('只在负责人点名')
    expect(effect[2]?.description).toContain('只在负责人点名')
    expect(effect[2]?.description).toContain('effect-reference')
    expect(JSON.stringify(effect)).not.toMatch(/eff_[0-9A-Z]{26}|\d+ 条/)
  })
})

describe('给助手的工具', () => {
  it('读用法、看资料和示例、拷进项目、新建、改、看各版和对比，没有删和退回', () => {
    const tools = toolsFor()
    expect(tools.map((tool) => tool.name)).toEqual([
      LIST_STYLES,
      GET_STYLE,
      GET_USAGE,
      LIST_MATERIALS,
      READ_MATERIAL,
      VIEW_EXAMPLE,
      COPY_MATERIAL,
      CREATE_STYLE,
      UPDATE_STYLE,
      LIST_VERSIONS,
      COMPARE_VERSIONS,
      PROPOSE_STYLE_CHANGES,
      LIST_STYLE_PROPOSALS,
      GET_CURATION,
      WRITE_MATERIAL,
      REMOVE_MATERIAL,
      UPDATE_DRAFT,
      FINISH_CURATION,
      ...EFFECT_CURATION_TOOLS,
      SAVE_AS_EFFECT,
      LIST_EFFECTS,
      GET_EFFECT,
    ])
    expect(tools.filter((tool) => tool.annotations?.readOnlyHint === false).map((tool) => tool.name)).toEqual([
      COPY_MATERIAL,
      CREATE_STYLE,
      UPDATE_STYLE,
      PROPOSE_STYLE_CHANGES,
      WRITE_MATERIAL,
      REMOVE_MATERIAL,
      UPDATE_DRAFT,
      FINISH_CURATION,
      WRITE_EFFECT_FILE,
      REMOVE_EFFECT_FILE,
      UPDATE_EFFECT_DRAFT,
      FINISH_EFFECT,
      SAVE_AS_EFFECT,
    ])
  })

  it('用法空着时 get_style 和 get_usage 点名 skill；列出各节，环节来自各插件的声明', async () => {
    const { call, style } = setup()
    const got = (await call(GET_STYLE, { id: style.id })).json()
    expect(got).toMatchObject({ id: style.id, version: 1, usageEmpty: USAGE_EMPTY(), overview: '', look: '' })
    expect(got.usage.map((item: { section: string }) => item.section)).toEqual(['overview', 'look', 'rough', 'render'])
    expect(got.materials).toMatchObject({ files: 7, top: ['00_索引.md', 'assets/', '案例/', '风格与动效系统_v1.md'] })
    expect(got.examples).toHaveLength(2)
    expect((await call(GET_USAGE, { id: style.id, section: 'nope' })).failed).toBe(true)
  })

  it('get_usage 按必守、倾向、参考分段，每段开头一句固定的话；品牌风格没分级的长相整节算必守', async () => {
    const { call, style } = setup()
    await call(UPDATE_STYLE, {
      id: style.id,
      version: 1,
      brand: true,
      usage: { look: '深底，绿字。', rough: '- 一条三镜\n### 必守\n- 标志在左上\n### 参考\n- 看案例的松紧' },
    })
    const rough = (await call(GET_USAGE, { id: style.id, section: 'rough' })).json()
    expect(rough.sections[0].tiers).toEqual([
      { tier: 'must', text: `${TIER_LEAD().must}\n- 标志在左上` },
      { tier: 'prefer', text: `${TIER_LEAD().prefer}\n- 一条三镜` },
      { tier: 'reference', text: `${TIER_LEAD().reference}\n- 看案例的松紧` },
    ])
    const look = (await call(GET_USAGE, { id: style.id, section: 'look' })).json()
    expect(look.sections[0].tiers).toEqual([{ tier: 'must', text: `${TIER_LEAD().must}\n深底，绿字。` }])
  })

  it('update_style 按节写、改示例的说明和挂的节；没声明的节不收；没写的节留着', async () => {
    const { call, style, library } = setup()
    const example = style.examples[0]?.id
    const saved = await call(UPDATE_STYLE, {
      id: style.id,
      version: 1,
      usage: { overview: '先读 00_索引.md。', look: '深底，粒子。', rough: '读 05_分镜推导.md。' },
      examples: [{ id: example, caption: '五点取样', section: 'look' }],
    })
    expect(saved.json()).toMatchObject({ ok: true, version: 2, link: styleLink(style.id) })
    expect((await call(UPDATE_STYLE, { id: style.id, version: 2, usage: { design: 'x' } })).text).toContain(
      '用法没有这一节：design',
    )
    expect((await call(UPDATE_STYLE, { id: style.id, version: 1, name: 'x' })).text).toContain('version 2')
    await call(UPDATE_STYLE, { id: style.id, version: 2, usage: { look: '深底。' } })
    expect(library.detail(style.id)?.sections).toEqual({
      overview: '先读 00_索引.md。',
      look: '深底。',
      rough: '读 05_分镜推导.md。',
    })
    const rough = (await call(GET_USAGE, { id: style.id, section: 'rough' })).json()
    const prefer = (text: string) => [{ tier: 'prefer', text: `${TIER_LEAD().prefer}\n${text}` }]
    expect(rough.sections).toEqual([
      { section: 'rough', name: '拆粗分镜', tiers: prefer('读 05_分镜推导.md。'), examples: [] },
    ])
    expect(rough.overview).toEqual({
      section: 'overview',
      name: '总述',
      tiers: prefer('先读 00_索引.md。'),
      examples: [],
    })
    expect(Object.keys(rough).indexOf('overview')).toBeLessThan(Object.keys(rough).indexOf('sections'))
    const look = (await call(GET_USAGE, { id: style.id, section: 'look' })).json()
    expect(look.sections[0].tiers).toEqual(prefer('深底。'))
    const onlyOverview = (await call(GET_USAGE, { id: style.id, section: 'overview' })).json()
    expect(onlyOverview.overview).toBeUndefined()
    expect(onlyOverview.sections.map((section: { section: string }) => section.section)).toEqual(['overview'])
    expect((await call(GET_USAGE, { id: style.id })).json().overview).toBeUndefined()
    await call(UPDATE_STYLE, { id: style.id, version: 3, usage: { overview: '' } })
    expect((await call(GET_USAGE, { id: style.id, section: 'rough' })).json().overview).toBeUndefined()
    const { result } = await call(GET_STYLE, { id: style.id })
    expect(result.content.map((part) => part.type)).toEqual(['text', 'text', 'text', 'image'])
    expect(result.content[1]).toEqual({ type: 'text', text: LOOK_IMAGES_NOTE() })
  })

  it('读资料：文字分页，图片给图，视频给时长和几张画面，音频给时长，字体只给种类', async () => {
    const { call, style } = setup()
    const first = await call(READ_MATERIAL, { id: style.id, path: '风格与动效系统_v1.md' })
    expect(first.json()).toMatchObject({ page: 1, pages: 2 })
    const second = await call(READ_MATERIAL, { id: style.id, path: '风格与动效系统_v1.md', page: 2 })
    expect(second.result.content[1]).toEqual({ type: 'text', text: '长'.repeat(10) })
    const image = await call(READ_MATERIAL, { id: style.id, path: '案例/参考图.png' })
    expect(image.result.content[1]).toMatchObject({ type: 'image', mimeType: 'image/png' })
    const video = await call(READ_MATERIAL, { id: style.id, path: '案例/成片.mp4' })
    expect(video.json()).toMatchObject({ duration: 20.4, frames: [0, 4.5] })
    expect(video.result.content.map((part) => part.type)).toEqual(['text', 'text', 'image', 'text', 'image'])
    expect((await call(READ_MATERIAL, { id: style.id, path: 'assets/audio/vo.wav' })).json()).toMatchObject({
      duration: 20.4,
    })
    expect((await call(READ_MATERIAL, { id: style.id, path: 'assets/fonts/a.otf' })).json()).toMatchObject({
      kind: 'font',
    })
    expect((await call(READ_MATERIAL, { id: style.id, path: 'assets/fonts' })).text).toContain('是目录')
    const listed = (await call(LIST_MATERIALS, { id: style.id, dir: 'assets/fonts/' })).json()
    expect(listed.files.map((file: { path: string }) => file.path)).toEqual([
      'assets/fonts/a.otf',
      'assets/fonts/b.otf',
    ])
    const example = (await call(VIEW_EXAMPLE, { id: style.id, example: style.examples[1]?.id })).json()
    expect(example).toMatchObject({ kind: 'video', name: '案例/成片.mp4', duration: 20.4 })
  })

  it('各版：谁改的、改了什么；换了资料后点名 skill 的核对用法，写出不在了的；对比两版、读以前的资料', async () => {
    const { call, style, library } = setup()
    await call(UPDATE_STYLE, {
      id: style.id,
      version: 1,
      usage: { overview: '先读 00_索引.md。', rough: '照「时长分档」。' },
    })
    const put = (data: string) => library.blobs.putBytes(Buffer.from(data))
    const index = put('# 索引\n\n## 新章')
    const replaced = recurate(library, style.id, [
      { path: '01_索引.md', hash: index.hash, size: index.size, kind: 'markdown' },
      ...library.materials(style.id).flatMap((file) => {
        if (file.path === '00_索引.md') return []
        const stored = library.material(style.id, file.path)
        return stored ? [{ ...file, hash: stored.hash }] : []
      }),
    ])
    expect(replaced.ok).toBe(true)
    const versions = (await call(LIST_VERSIONS, { id: style.id })).json()
    expect(
      versions.versions.map((entry: { version: number; by: string; what: string }) => [
        entry.version,
        entry.by,
        entry.what,
      ]),
    ).toEqual([
      [3, '助手', '导入新版本（助手整理）：示例：加 1；资料：加 1、去 1；原件：加 1、去 1'],
      [2, '助手', '用法：总述、拆粗分镜'],
      [1, '负责人', '新建'],
    ])
    const got = (await call(GET_STYLE, { id: style.id })).json()
    expect(got.materialsChanged).toMatchObject({ from: 2, to: 3, note: CHECK_NOTE() })
    expect(got.staleUsage).toEqual([{ section: 'overview', name: '总述', goneFiles: ['00_索引.md'] }])
    const usage = (await call(GET_USAGE, { id: style.id, section: 'overview' })).json()
    expect(usage.sections[0]).toMatchObject({ goneFiles: ['00_索引.md'] })
    const compared = (await call(COMPARE_VERSIONS, { id: style.id, from: 1 })).json()
    expect(compared).toMatchObject({
      from: 1,
      to: 3,
      materials: { added: [{ path: '01_索引.md' }], removed: [{ path: '00_索引.md' }], changed: [] },
    })
    expect(compared.usage.map((item: { section: string }) => item.section)).toEqual(['overview', 'rough'])
    expect(compared.usage[0].diff).toContain('+先读 00_索引.md。')
    expect((await call(COMPARE_VERSIONS, { id: style.id, from: 1, path: '00_索引.md' })).text).toContain(
      '只在第 1 版里',
    )
    expect((await call(COMPARE_VERSIONS, { id: style.id, from: 9 })).failed).toBe(true)
    const old = await call(READ_MATERIAL, { id: style.id, path: '00_索引.md', version: 1 })
    expect(old.result.content[1]).toEqual({ type: 'text', text: '# 索引' })
    expect((await call(READ_MATERIAL, { id: style.id, path: '00_索引.md' })).text).toContain('资料里没有')
    const listed = (await call(LIST_MATERIALS, { id: style.id, version: 1 })).json()
    expect(listed).toMatchObject({ version: 1, total: 7 })
  })

  it('对比两版的一个文本文件给统一格式的 diff', async () => {
    const { call, style, library } = setup()
    const next = library.blobs.putBytes(Buffer.from('# 索引\n\n新的一行'))
    recurate(
      library,
      style.id,
      library.materials(style.id).flatMap((file) => {
        const stored = library.material(style.id, file.path)
        if (!stored) return []
        return [
          file.path === '00_索引.md' ? { ...file, hash: next.hash, size: next.size } : { ...file, hash: stored.hash },
        ]
      }),
    )
    const diff = await call(COMPARE_VERSIONS, { id: style.id, from: 1, to: 2, path: '00_索引.md' })
    expect(diff.json()).toMatchObject({ path: '00_索引.md', from: 1, to: 2, pages: 1 })
    expect(diff.result.content[1]).toMatchObject({ type: 'text', text: expect.stringContaining('+新的一行') })
  })

  it('拷资料进项目：一个文件、整个目录；没有项目的对话拷不了', async () => {
    const { call, style, project } = setup()
    const one = await call(COPY_MATERIAL, { id: style.id, path: 'assets/fonts/a.otf', to: 'video/fonts/' })
    expect(one.json()).toEqual({ ok: true, copied: ['video/fonts/a.otf'], unchanged: [] })
    const all = await call(COPY_MATERIAL, { id: style.id, path: 'assets/fonts', to: 'video/fonts' })
    expect(all.json()).toEqual({ ok: true, copied: ['video/fonts/b.otf'], unchanged: ['video/fonts/a.otf'] })
    expect(readFileSync(path.join(project, 'video/fonts/b.otf'), 'utf8')).toBe('FONT')
    expect((await call(COPY_MATERIAL, { id: style.id, path: 'nope', to: 'x' })).failed).toBe(true)
    expect((await call(COPY_MATERIAL, { id: style.id, path: 'assets/fonts', to: '.git/x' })).text).toContain('.git')
    expect((await call(COPY_MATERIAL, { id: style.id, path: 'assets/fonts', to: 'x' }, null)).failed).toBe(true)
  })

  it('新建可以只给名字，返回建成声明', async () => {
    const { call } = setup()
    const made = await call(CREATE_STYLE, { name: '纸面', look: '白底。' })
    expect(made.json()).toMatchObject({ ok: true, name: '纸面' })
    expect(made.result._meta).toBeDefined()
    expect((await call(CREATE_STYLE, { name: '' })).failed).toBe(true)
    const listed = (await call(LIST_STYLES)).json()
    expect(listed.styles.find((item: { name: string }) => item.name === '纸面')).toMatchObject({
      look: '白底。',
      usage: [STYLE_LOOK],
    })
  })

  it('工具从接口上列得出、调得到，带上对话的项目，别的方法不收', async () => {
    const { style, project } = setup()
    const deps = {
      library: lib?.library,
      media: {
        probe: async () => ({ duration: null, width: null, height: null }),
        frames: async () => [],
        agentImage: async () => null,
      },
      stages: { list: async () => ({ stages: [], error: null }) },
      projects: { dirOf: async (id: string) => (id === 'prj_x' ? project : 'nope') },
    } as unknown as McpDeps
    const handle = createMcpHandler(deps)
    const rpc = async (method: string, params: object) => {
      const response = await handle(
        new Request('http://x/mcp', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            'x-dfs-project-id': 'prj_x',
          },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        }),
      )
      return ((await response.json()) as { result: { tools?: { name: string }[]; content?: { text: string }[] } })
        .result
    }
    expect((await rpc('tools/list', {})).tools?.map((tool) => tool.name)).toContain(COPY_MATERIAL)
    const copied = await rpc('tools/call', {
      name: COPY_MATERIAL,
      arguments: { id: style.id, path: '00_索引.md', to: 'notes/index.md' },
    })
    expect(JSON.parse(copied.content?.[0]?.text ?? '{}')).toMatchObject({ copied: ['notes/index.md'] })
    expect((await handle(new Request('http://x/mcp'))).status).toBe(405)
  })

  it('流程和目录点名 skill『整理风格』，不再写"只写长相"', () => {
    const guide = read(fileURLToPath(new URL('../agent/styles.md', import.meta.url)), 'utf8')
    expect(guide).toContain('整理风格')
    expect(guide).not.toContain('只写长什么样')
  })
})

describe('风格提议', () => {
  const source = { kind: 'message', label: '强调色只能一处，第二个彩色一出来就廉价', link: '/t/thr_1' }

  it('消息、撤销的来源不写地址时指现在这个对话', async () => {
    const { call, style, library } = setup()
    const made = await call(PROPOSE_STYLE_CHANGES, {
      id: style.id,
      items: [
        {
          kind: 'rule',
          section: 'rough',
          text: '- 口播一条 16 个字以内',
          reason: '说了两次',
          sources: [
            { kind: 'message', label: '口播太长' },
            { kind: 'undo', label: '撤销：又长了' },
            { kind: 'message', label: '别的对话里说过', link: '/t/thr_9' },
          ],
        },
      ],
    })
    expect(library.proposals({ batch: made.json().batch })[0]?.sources.map((item) => item.link)).toEqual([
      '/t/thr_1',
      '/t/thr_1',
      '/t/thr_9',
    ])
  })

  it('提一批：放一张卡片，记下哪个工程、哪个对话；拒过的、已有的、待采纳里有的不收', async () => {
    const { call, style, library } = setup()
    library.update(style.id, { sections: { rough: '- 字幕放在下三分之一' } }, 1)
    const made = await call(PROPOSE_STYLE_CHANGES, {
      id: style.id,
      items: [
        { kind: 'rule', section: 'rough', text: '- 强调色只能一处', reason: '说了三次', sources: [source] },
        { kind: 'check', section: 'render', text: '- 四角亮度不高于 8%', reason: '第 7、12 条没过', sources: [source] },
        { kind: 'rule', section: 'rough', text: '- 字幕放在下三分之一', reason: '重复', sources: [source] },
        {
          kind: 'counter',
          section: 'look',
          text: '不要这样：两个彩色抢眼',
          reason: '退回的关键帧',
          sources: [{ kind: 'feedback', label: '4.2 退回' }],
          example: { shot: 's1' },
        },
      ],
    })
    expect(made.failed).toBe(false)
    const body = made.json()
    expect(body.proposals.map((item: { kind: string }) => item.kind)).toEqual(['rule', 'check', 'counter'])
    expect(body.refused).toEqual([{ item: 3, reason: '用法这一节里已经有了' }])
    const card = made.result._meta?.[CARD_META_KEY] as { window: string; params: Record<string, string>; title: string }
    expect(card).toMatchObject({ window: 'styles', params: { proposals: body.batch } })
    expect(card.title).toContain('3 条')
    const saved = library.proposals({ batch: body.batch })
    expect(saved[0]).toMatchObject({
      projectId: 'prj_x',
      projectName: '004 粒子',
      threadTitle: '做 004',
      status: 'pending',
    })
    expect(saved[2]?.example).toMatchObject({ kind: 'image' })
    expect(saved[2]?.sources).toEqual([{ kind: 'feedback', label: '4.2 退回', link: null }])
    const again = await call(PROPOSE_STYLE_CHANGES, {
      id: style.id,
      items: [{ kind: 'rule', section: 'rough', text: '- 强调色只能一处！', reason: '再提', sources: [source] }],
    })
    expect(again.json()).toMatchObject({ ok: false, refused: [{ item: 1, reason: expect.stringContaining('待采纳') }] })
    expect(again.result._meta).toBeUndefined()
    const first = saved[0]?.id ?? ''
    expect(library.reject(first).ok).toBe(true)
    const rejected = await call(PROPOSE_STYLE_CHANGES, {
      id: style.id,
      items: [{ kind: 'rule', section: 'rough', text: '- 强调色只能有一处', reason: '再提', sources: [source] }],
    })
    expect(rejected.json().refused[0].reason).toContain('拒过')
  })

  it('写错的不收：节、来源的地址、示例的图', async () => {
    const { call, style } = setup()
    const item = { kind: 'rule', section: 'rough', text: '- 一条', reason: '为什么', sources: [source] }
    const bad = async (patch: object) =>
      await call(PROPOSE_STYLE_CHANGES, { id: style.id, items: [{ ...item, ...patch }] })
    expect((await bad({ section: 'nope' })).text).toContain('section 不对')
    expect((await bad({ sources: [{ kind: 'message', label: 'x', link: 'https://example.com' }] })).text).toContain(
      '工作台里的地址',
    )
    expect((await bad({ sources: [] })).text).toContain('来源')
    const shot = await bad({ kind: 'example', text: '照这样', example: { shot: 'gone' } })
    expect(shot.json().refused[0].reason).toContain('不存在镜头')
    const outside = await bad({ kind: 'example', text: '照这样', example: { file: '../x.png' } })
    expect(outside.json().refused[0].reason).toContain('相对路径')
  })

  it('采纳记一版：作者是助手提议、负责人采纳，带来源；改字后采纳用改过的字；和资料不同时补以此为准', async () => {
    const { call, style, library } = setup()
    library.update(style.id, { sections: { rough: '- 字幕放在下三分之一\n- 转场 0.3 秒' } }, 1)
    const made = (
      await call(PROPOSE_STYLE_CHANGES, {
        id: style.id,
        items: [
          {
            kind: 'rule',
            section: 'rough',
            find: '- 转场 0.3 秒',
            text: '- 转场至少 0.5 秒',
            reason: '两次撤销了转场太快的一轮',
            sources: [{ kind: 'undo', label: '撤销：转场太快', link: '/t/thr_1' }],
            conflict: { chapter: '风格与动效系统_v1.md · 转场', says: '0.3 秒' },
          },
          { kind: 'check', section: 'render', text: '- 四角亮度不高于 8%', reason: '没过', sources: [source] },
          {
            kind: 'example',
            section: 'look',
            text: '认可的关键帧',
            reason: '负责人说好',
            sources: [source],
            example: { file: 'out.mp4', at: 2 },
          },
        ],
      })
    ).json()
    const batch = library.proposals({ batch: made.batch })
    const [rule, check, example] = ['rule', 'check', 'example'].map((kind) => batch.find((item) => item.kind === kind))
    expect(example?.kind).toBe('example')
    const adopted = library.adopt(rule?.id ?? '')
    expect(adopted).toMatchObject({ ok: true, proposal: { status: 'adopted', adoptedVersion: 3 } })
    const detail = library.detail(style.id)
    expect(detail?.sections.rough).toBe(
      '- 字幕放在下三分之一\n- 转场至少 0.5 秒（与资料「风格与动效系统_v1.md · 转场」不同，以此为准）',
    )
    const history = library.history(style.id) ?? []
    expect(history[0]).toMatchObject({
      by: 'adopted',
      action: 'adopt',
      proposal: { id: rule?.id, reason: '两次撤销了转场太快的一轮', projectName: '004 粒子', threadTitle: '做 004' },
    })
    expect(library.adopt(check?.id ?? '', '- 四角亮度不高于 6%')).toMatchObject({
      ok: true,
      proposal: { edited: true },
    })
    expect(check?.tier).toBe('must')
    expect(library.detail(style.id)?.sections.render).toBe('### 必守\n- 四角亮度不高于 6%')
    expect(library.adopt(example?.id ?? '').ok).toBe(true)
    const added = library.detail(style.id)?.examples.at(-1)
    expect(added).toMatchObject({ source: 'added', section: 'look', caption: '认可的关键帧', counter: false })
    expect(added?.name).toContain('out.mp4-第2秒')
    expect(library.adopt(rule?.id ?? '')).toMatchObject({ ok: false, error: '这条已采纳' })
    const listed = (await call(LIST_STYLE_PROPOSALS, { id: style.id, status: 'adopted' })).json()
    expect(listed.total).toBe(3)
  })

  it('改或去掉现有的示例：find 写示例 ID；资料里的示例只能改说明；拒过的不再提', async () => {
    const { call, style, library } = setup()
    const added = (
      await call(PROPOSE_STYLE_CHANGES, {
        id: style.id,
        items: [
          {
            kind: 'counter',
            section: 'rough',
            text: '不要这样：粒子全没了',
            reason: '负责人说以后都别这样',
            sources: [source],
            example: { file: 'out.mp4', at: 2 },
          },
        ],
      })
    ).json()
    const [counter] = library.proposals({ batch: added.batch })
    expect(library.adopt(counter?.id ?? '').ok).toBe(true)
    const listed = (await call(LIST_STYLE_PROPOSALS, { id: style.id, status: 'adopted' })).json()
    const exampleId = listed.proposals[0].exampleId as string
    expect(library.detail(style.id)?.examples.find((item) => item.id === exampleId)).toMatchObject({
      counter: true,
      caption: '不要这样：粒子全没了',
    })
    const materialsExample = library.detail(style.id)?.examples.find((item) => item.source === 'materials')?.id ?? ''
    const conflict = { chapter: '02_视觉语法.md §2.7', says: '转场可以 0.5 秒纯黑' }
    const made = await call(PROPOSE_STYLE_CHANGES, {
      id: style.id,
      items: [
        { kind: 'counter', section: 'rough', find: exampleId, text: '', reason: '新资料允许', sources: [source] },
        { kind: 'example', section: 'look', find: 'ex_gone', text: '照这样', reason: 'x', sources: [source] },
        { kind: 'example', section: 'look', find: materialsExample, text: '', reason: 'x', sources: [source] },
        {
          kind: 'example',
          section: 'look',
          find: materialsExample,
          text: '资料里的参考',
          reason: '补说明',
          sources: [source],
          conflict,
        },
      ],
    })
    const body = made.json()
    expect(body.refused).toEqual([
      { item: 2, reason: expect.stringContaining('没有示例 ex_gone') },
      { item: 3, reason: expect.stringContaining('资料示例无法删除') },
    ])
    const [removal, caption] = library.proposals({ batch: body.batch })
    expect(removal).toMatchObject({ find: exampleId, exampleId, current: '不要这样：粒子全没了', stale: false })
    expect(proposalWords(removal as StyleProposal)).toBe('去掉示例')
    expect(proposalWords(caption as StyleProposal)).toBe('改示例的说明')
    expect(library.proposalFile(removal?.id ?? '')).not.toBeNull()
    expect(library.adopt(caption?.id ?? '').ok).toBe(true)
    expect(library.detail(style.id)?.examples.find((item) => item.id === materialsExample)?.caption).toBe(
      '资料里的参考（与资料「02_视觉语法.md §2.7」不同，以此为准）',
    )
    expect(library.adopt(removal?.id ?? '').ok).toBe(true)
    expect(library.detail(style.id)?.examples.some((item) => item.id === exampleId)).toBe(false)
    expect(library.history(style.id)?.[0]).toMatchObject({ by: 'adopted', proposal: { id: removal?.id } })
    const item = { kind: 'example', section: 'look', find: materialsExample, reason: 'x', sources: [source] }
    const other = await call(PROPOSE_STYLE_CHANGES, { id: style.id, items: [{ ...item, text: '资料里另一张参考图' }] })
    expect(library.reject(other.json().proposals[0].id).ok).toBe(true)
    const again = await call(PROPOSE_STYLE_CHANGES, {
      id: style.id,
      items: [{ ...item, text: '资料里的另一张参考图' }],
    })
    expect(again.json().refused[0].reason).toContain('拒过')
    const bad = await call(PROPOSE_STYLE_CHANGES, {
      id: style.id,
      items: [{ ...item, text: '改', example: { file: 'out.mp4' } }],
    })
    expect(bad.text).toContain('不带 example')
  })

  it('这一节在提议之后改了、要改的那段不在时不采纳，标成过时', async () => {
    const { call, style, library } = setup()
    library.update(style.id, { sections: { rough: '- 转场 0.3 秒' } }, 1)
    const made = (
      await call(PROPOSE_STYLE_CHANGES, {
        id: style.id,
        items: [
          {
            kind: 'rule',
            section: 'rough',
            find: '- 转场 0.3 秒',
            text: '- 转场 0.5 秒',
            reason: 'x',
            sources: [source],
          },
        ],
      })
    ).json()
    library.update(style.id, { sections: { rough: '- 转场 0.4 秒' } }, 2)
    const [proposal] = library.proposals({ batch: made.batch })
    expect(proposal?.stale).toBe(true)
    expect(library.adopt(proposal?.id ?? '')).toMatchObject({ ok: false })
    expect(library.proposal(proposal?.id ?? '')?.status).toBe('pending')
  })
})

describe('整理的工具', () => {
  it('导入交来整理：读原件、写资料带为什么、写用法挑封面，品牌不由助手定；整理完才在别处读到', async () => {
    const { call, drafts, blobs, project } = setup()
    const put = (path: string, data: string | Buffer, kind: 'markdown' | 'text' | 'image') => {
      const stored = blobs.putBytes(Buffer.from(data))
      return { path, hash: stored.hash, size: stored.size, kind }
    }
    const draft = drafts.startImport({
      name: '新风格',
      source: 'v1.zip',
      originals: [
        put('01_总纲.md', '# 总纲\n\n路径 E:\\aa工作', 'markdown'),
        put('合订版.md', '# 合订', 'markdown'),
        put('案例/图.png', PNG, 'image'),
      ],
      cover: null,
    })
    const listed = (await call(LIST_STYLES)).json()
    expect(listed.styles.at(-1)).toMatchObject({ id: draft.id, curating: expect.stringContaining('整理中') })
    expect((await call(GET_STYLE, { id: draft.id })).json()).toMatchObject({ curating: expect.any(String) })
    expect((await call(GET_USAGE, { id: draft.id })).text).toContain('整理中')
    const originals = (await call(LIST_MATERIALS, { id: draft.id, originals: true })).json()
    expect(originals).toMatchObject({ draft: true, originals: true, total: 3 })
    const read = await call(READ_MATERIAL, { id: draft.id, path: '01_总纲.md', originals: true })
    expect(read.result.content[1]).toMatchObject({ text: expect.stringContaining('E:\\aa工作') })
    expect((await call(WRITE_MATERIAL, { id: draft.id, path: '01_总纲.md', text: 'x' })).text).toContain('reason')
    const wrote = await call(WRITE_MATERIAL, {
      id: draft.id,
      path: '01_总纲.md',
      edits: [{ find: 'E:\\aa工作', replace: '项目目录' }],
      reason: '剪辑师本机的路径换成项目目录',
    })
    expect(wrote.json()).toMatchObject({ ok: true, entry: { what: '改', file: '01_总纲.md' } })
    expect((await call(REMOVE_MATERIAL, { id: draft.id, path: '合订版.md', reason: '12 章的合订版' })).failed).toBe(
      false,
    )
    const diff = await call(GET_CURATION, { id: draft.id, path: '01_总纲.md' })
    expect(diff.result.content[1]).toMatchObject({ text: expect.stringContaining('+路径 项目目录') })
    expect((await call(UPDATE_DRAFT, { id: draft.id, brand: true })).text).toContain('品牌标记不由助手定')
    expect((await call(FINISH_CURATION, { id: draft.id })).text).toContain('总述、长相还空着')
    const curation = (await call(GET_CURATION, { id: draft.id })).json()
    expect(curation).toMatchObject({
      curating: true,
      kind: '导入',
      originals: { files: 3 },
      materials: { files: 2 },
      entries: [
        { what: '改', file: '01_总纲.md', reason: '剪辑师本机的路径换成项目目录' },
        { what: '去', file: '合订版.md', reason: '12 章的合订版' },
      ],
    })
    const example = curation.examples[0]
    const updated = await call(UPDATE_DRAFT, {
      id: draft.id,
      name: '深色粒子风',
      usage: { overview: '先读 01_总纲.md。', look: '深底。', rough: '照总纲拆。' },
      examples: [{ id: example.id, caption: '参考', section: 'look' }],
      cover: '案例/图.png',
    })
    expect(updated.json()).toMatchObject({ ok: true, name: '深色粒子风', cover: true })
    const copied = await call(COPY_MATERIAL, { id: draft.id, path: '合订版.md', to: 'ref/', originals: true })
    expect(copied.json()).toMatchObject({ ok: true })
    expect(readFileSync(path.join(project, 'ref', '合订版.md'), 'utf8')).toBe('# 合订')
    const finished = await call(FINISH_CURATION, { id: draft.id })
    expect(finished.json()).toMatchObject({ ok: true, id: draft.id, version: 1, entries: 2 })
    expect(finished.result._meta).toBeDefined()
    const style = (await call(GET_STYLE, { id: draft.id })).json()
    expect(style).toMatchObject({ name: '深色粒子风', brand: false, materials: { files: 2 } })
    expect((await call(WRITE_MATERIAL, { id: draft.id, path: 'a.md', text: 'x', reason: 'x' })).text).toContain(
      '没有在整理',
    )
    const record = (await call(GET_CURATION, { id: draft.id })).json()
    expect(record).toMatchObject({ curating: false, entries: [{ what: '改', namedIn: ['overview'] }, { what: '去' }] })
  })
})
