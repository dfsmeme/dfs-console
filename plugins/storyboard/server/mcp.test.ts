import { ASSET_A, ASSET_B, cleanTempDirs, writeFile } from '@dfs/plugin-server/testing'
import { afterEach, describe, expect, it } from 'vitest'
import { createMcpHandler, StoryboardTools, TOOL, toolsFor } from './mcp.ts'
import {
  brandLayer,
  freedomNote,
  mainChanged,
  mainDeclined,
  mainUsage,
  mcpInstructions,
  noMain,
  noStyle,
} from './mcp-guide.ts'
import { agent, HUB, owner, panelOf, STYLE_A, STYLE_B, STYLE_C, setup } from './testing.ts'

afterEach(cleanTempDirs)

const TURN = { threadId: 't1', turnId: 'u1' }

function started(empty = false) {
  const s = setup()
  if (!empty) agent(s, [structuredClone(HUB)])
  const tools = new StoryboardTools(s.service, TURN)
  const raw = (name: string, args: object = {}) => tools.call(name, args)
  const call = async (name: string, args: object = {}) => {
    const result = await raw(name, args)
    const text = (result.content[0] as { text: string }).text
    if (result.isError) throw new Error(text)
    return JSON.parse(text)
  }
  return { s, raw, call }
}

describe('给助手的工具', () => {
  it('没有确认、定稿、导出的工具和说法', () => {
    expect(toolsFor().map((tool) => tool.name)).toEqual(Object.values(TOOL))
    const all = `${mcpInstructions()}${JSON.stringify(toolsFor())}`
    for (const word of ['storyboard.json', 'storyboard.md', 'lines.json', '导出', '口播建议', '画面组件', 'confirm'])
      expect(all).not.toContain(word)
  })

  it('爬坡的两个工具标了场合 climb，只给爬坡里改的一方列，别的不标', () => {
    const tagged = toolsFor()
      .filter((tool) => tool._meta?.['dfs/audience'])
      .map((tool) => [tool.name, tool._meta?.['dfs/audience']])
    expect(tagged).toEqual([
      [TOOL.getClimbRound, 'climb'],
      [TOOL.saveClimbRound, 'climb'],
    ])
  })

  it('经 MCP 列得出工具', async () => {
    const { s } = started()
    const res = await createMcpHandler(s.service)(
      new Request('http://x/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
      }),
    )
    const body = (await res.json()) as { result: { tools: { name: string }[] } }
    expect(body.result.tools.map((tool) => tool.name)).toContain('get_panels')
  })

  it('从空的写起：加分镜、自动起 ID、记进这一轮', async () => {
    const { s, call } = started(true)
    const result = await call(TOOL.addPanels, {
      panels: [
        {
          id: 'secret',
          name: '揭秘',
          lines: ['这背后的秘密', '其实很简单'],
          materials: [{ what: '录插件商店' }, { id: 'sku', what: '商品表', ref: `asset:${ASSET_A}` }],
        },
        { materials: [{ id: 'm1', what: '录插件商店' }] },
      ],
    })
    expect(result).toMatchObject({
      ok: true,
      panels: [{ id: 'secret', number: 1, materials: [{ id: 'm1' }, { id: 'sku' }] }, { id: 'p1' }],
    })
    expect(result.panels[0].shots).toBeUndefined()
    expect(result.next).toBeUndefined()
    expect(result.panels[0].link).toContain('tab=storyboard')
    expect(panelOf(s, 'secret').materials).toMatchObject([
      { id: 'm1', ref: null },
      { id: 'sku', ref: { kind: 'asset', assetId: ASSET_A } },
    ])
    expect(s.service.turnUndo({ ...TURN, action: 'check', confirmed: false })).toMatchObject({ changed: true })
  })
  it('加了分镜时在返回里声明建了东西：工作台开分镜窗口、停在新加的第一条；只改不声明', async () => {
    const { raw } = started()
    const added = await raw(TOOL.addPanels, {
      panels: [
        { id: 'n1', lines: ['一'] },
        { id: 'n2', lines: ['二'] },
      ],
    })
    expect(added._meta).toEqual({ 'dfs/created': [{ window: 'storyboard', params: { panel: 'n1' } }] })
    const { panels } = JSON.parse((added.content[0] as { text: string }).text)
    const updated = await raw(TOOL.updatePanel, { panel: 'n1', version: panels[0].version, lines: ['改'] })
    expect(updated.isError).toBeFalsy()
    expect(updated._meta?.['dfs/created']).toBeUndefined()
    const read = await raw(TOOL.getStoryboard)
    expect(read._meta).toBeUndefined()
  })

  it('改的返回里写这次作用在哪条上', async () => {
    const { raw, call } = started()
    const read = await call(TOOL.getPanels, { panels: ['hub2'] })
    const panel = await raw(TOOL.updatePanel, { panel: 'hub2', version: read.panels[0].version, visual: '换' })
    expect(panel._meta).toEqual({ 'dfs/subject': '第 2 个分镜' })
    const failed = await raw(TOOL.updatePanel, { panel: 'hub2', version: 0, visual: '推' })
    expect(failed.isError).toBe(true)
    expect(failed._meta).toBeUndefined()
  })
  it('读几条带叠好的风格、素材；读整份带项目', async () => {
    const { s, call } = started()
    s.host.addStyle(STYLE_A, '杂志', '深底，一个强调色')
    owner(s, [{ op: 'update_board', style: { main: STYLE_A, notes: '别闪' } }])
    writeFile(s.dir, 'remotion/package.json', '{"dependencies":{"remotion":"4"}}')
    writeFile(s.dir, '.dfs/project.json', '{"id":"p","engine":"remotion","engineDir":"remotion"}')
    const [panel] = (await call(TOOL.getPanels, { panels: ['hub1'] })).panels
    expect(panel.style).toEqual([
      { level: 1, notes: '别闪' },
      { level: 2, styleId: STYLE_A, name: '杂志', brand: false, role: '主风格', look: '深底，一个强调色' },
    ])
    s.host.stylesDown = true
    expect((await call(TOOL.getPanels, { panels: ['hub1'] })).panels[0].style[1]).toMatchObject({
      styleId: STYLE_A,
      brand: '取不到，不知道是不是品牌',
      problem: expect.stringContaining('长相取不到'),
    })
    expect(panel.lines).toEqual([{ id: 'hub1_1', text: '这个对话框已经变成了一个神经中枢' }])
    for (const field of ['shots', 'seconds', 'design', 'ownStyle', 'usedInKeyframes'])
      expect(panel[field]).toBeUndefined()
    await expect(call(TOOL.getPanels, { panels: ['nope'] })).rejects.toThrow('没有分镜 nope')
    const board = await call(TOOL.getStoryboard)
    expect(board).toMatchObject({
      size: { width: 1080, height: 1920 },
      engine: { engine: 'remotion', dir: 'remotion' },
    })
    expect(board.panels.map((item: { id: string }) => item.id)).toEqual(['hub1', 'hub2'])
    expect(board.panels[0].shots).toBeUndefined()
  })
  it('整份没有主风格时提醒拆分镜前先问；有主风格时写明每个环节先读哪一节', async () => {
    const { s, call } = started()
    expect(await call(TOOL.getStoryboard)).toMatchObject({ style: [], mainStyleMissing: noMain() })
    expect((await call(TOOL.getPanels, { panels: ['hub1'] })).panels[0].styleMissing).toBe(noStyle())
    s.host.addStyle(STYLE_A, '暗底', '黑底', false, 1)
    owner(s, [{ op: 'update_board', style: { main: STYLE_A } }])
    const board = await call(TOOL.getStoryboard)
    expect(board.mainStyleMissing).toBeUndefined()
    expect(board.mainStyle).toEqual({
      styleId: STYLE_A,
      name: '暗底',
      link: `/g/styles?view=${encodeURIComponent(`style=${STYLE_A}`)}`,
      usage: mainUsage(),
      freedom: freedomNote('balanced'),
    })
    owner(s, [{ op: 'update_board', style: { main: STYLE_A, freedom: 'free' } }])
    expect((await call(TOOL.getStoryboard)).mainStyle.freedom).toBe(freedomNote('free'))
    owner(s, [{ op: 'update_board', style: { main: STYLE_A } }])
    expect(board.style).toEqual([
      {
        level: 1,
        styleId: STYLE_A,
        name: '暗底',
        brand: false,
        role: '主风格',
      },
    ])
    const panels = await call(TOOL.getPanels, { panels: ['hub1'] })
    expect(panels.mainStyle).toMatchObject({ styleId: STYLE_A, usage: mainUsage() })
    expect(panels.panels[0].styleMissing).toBeUndefined()
  })

  it('负责人说不用主风格：不再问', async () => {
    const { s, call } = started()
    expect((await call(TOOL.getPanels, { panels: ['hub2'] })).panels[0].styleMissing).toBe(noStyle())
    await call(TOOL.updateStoryboard, { version: s.service.board.version, style: { noMain: true } })
    expect(s.service.board.style).toMatchObject({ main: null, noMain: true })
    const board = await call(TOOL.getStoryboard)
    expect(board).toMatchObject({ mainStyle: mainDeclined() })
    expect(board.mainStyleMissing).toBeUndefined()
    expect((await call(TOOL.getPanels, { panels: ['hub2'] })).panels[0].styleMissing).toBeUndefined()
  })

  it('一条分镜不能另挂风格、没有口播时的秒数：工具里没有这两项', () => {
    for (const name of [TOOL.addPanels, TOOL.updatePanel]) {
      const schema = JSON.stringify(toolsFor().find((tool) => tool.name === name)?.inputSchema)
      expect(schema).not.toContain('"style"')
      expect(schema).not.toContain('"seconds"')
    }
  })
  it('改整份的风格：设主风格清掉不用；两样一起写、整份挂不是品牌的报错；换了主风格提醒写哪几条要重拆', async () => {
    const { s, call } = started()
    s.host.addStyle(STYLE_A, '杂志', '深底').addStyle(STYLE_B, '白纸', '白底').addStyle(STYLE_C, '品牌', '红标', true)
    await call(TOOL.updateStoryboard, { version: s.service.board.version, style: { noMain: true } })
    const first = await call(TOOL.updateStoryboard, {
      version: s.service.board.version,
      style: { main: STYLE_A, styleIds: [STYLE_C] },
    })
    expect(s.service.board.style).toEqual({ main: STYLE_A, noMain: false, styleIds: [STYLE_C], notes: '' })
    expect(first.next).toBe(mainChanged())
    await expect(
      call(TOOL.updateStoryboard, { version: s.service.board.version, style: { main: STYLE_B, noMain: true } }),
    ).rejects.toThrow('main 和 noMain 只能写一个')
    await expect(
      call(TOOL.updateStoryboard, { version: s.service.board.version, style: { styleIds: [STYLE_C, STYLE_B] } }),
    ).rejects.toThrow('白纸 不是品牌风格')
    const notes = await call(TOOL.updateStoryboard, { version: s.service.board.version, style: { notes: '别闪' } })
    expect(notes.next).toBeUndefined()
    expect(s.service.board.style).toMatchObject({ main: STYLE_A, styleIds: [STYLE_C], notes: '别闪' })
    const [brand] = (await call(TOOL.getPanels, { panels: ['hub1'] })).panels[0].style
    expect(brand).toMatchObject({ styleId: STYLE_C, brand: true, role: brandLayer() })
  })

  it('还没有主风格时加分镜，返回里提醒先问', async () => {
    const { call } = started(true)
    const added = await call(TOOL.addPanels, { panels: [{ lines: ['一句'] }] })
    expect(added.mainStyleMissing).toBe(noMain())
  })

  it('改一条只改给了的；版本对不上就不写，写明先读', async () => {
    const { s, call } = started()
    const { version } = panelOf(s, 'hub1')
    owner(s, [{ op: 'update_panel', id: 'hub1', lines: ['负责人改的'] }])
    await expect(call(TOOL.updatePanel, { panel: 'hub1', version, visual: 'x' })).rejects.toThrow(
      '保存失败：分镜 hub1 已被负责人修改，先用 get_panels 读取最新内容',
    )
    await expect(call(TOOL.updatePanel, { panel: 'hub1', visual: 'x' })).rejects.toThrow('要给 version')
    await call(TOOL.updatePanel, { panel: 'hub1', version: panelOf(s, 'hub1').version, visual: 'x' })
    expect(panelOf(s, 'hub1')).toMatchObject({ visual: 'x', lines: [{ text: '负责人改的' }] })
  })

  it('还没有的素材能写怎么补，换说明时留着，关联上就去掉', async () => {
    const { s, call } = started()
    const version = () => panelOf(s, 'hub1').version
    const material = () => panelOf(s, 'hub1').materials[0]
    await call(TOOL.updatePanel, {
      panel: 'hub1',
      version: version(),
      materials: [{ id: 'm1', what: '数字弹出', make: 'code' }],
    })
    await call(TOOL.updatePanel, { panel: 'hub1', version: version(), materials: [{ id: 'm1', what: '数字弹出来' }] })
    expect(material()).toMatchObject({ what: '数字弹出来', make: 'code' })
    expect((await call(TOOL.getStoryboard)).panels[0].materials[0].make).toBe('code')
    await call(TOOL.linkMaterial, { material: 'm1', ref: `asset:${ASSET_A}` })
    expect(material()?.make).toBeUndefined()
  })

  it('素材没写 ref 的留着原来的', async () => {
    const { s, call } = started()
    owner(s, [
      {
        op: 'update_panel',
        id: 'hub1',
        materials: [{ id: 'a', what: 'x', ref: { kind: 'file', path: 'a.png' } }],
      },
    ])
    await call(TOOL.updatePanel, {
      panel: 'hub1',
      version: panelOf(s, 'hub1').version,
      materials: [{ id: 'a', what: '改名' }, { what: '录一段' }],
    })
    expect(panelOf(s, 'hub1')).toMatchObject({
      materials: [
        { id: 'a', what: '改名', ref: { kind: 'file', path: 'a.png' } },
        { what: '录一段', ref: null },
      ],
    })
    await expect(call(TOOL.linkMaterial, { material: 'a', ref: 'https://x/a.png' })).rejects.toThrow('asset:')
    await call(TOOL.linkMaterial, { material: 'a', ref: `asset:${ASSET_A}` })
    expect(panelOf(s, 'hub1').materials[0]?.ref).toEqual({ kind: 'asset', assetId: ASSET_A })
  })

  it('配图素材带起止：几段分别挂上，读出来写成时刻；换了素材去掉起止和存疑；超出时长写明', async () => {
    const { s, call } = started()
    s.host.library.addAsset(ASSET_B, '04_商品上身图与回填.mp4', null, 'screen', 1109.5)
    const ref = `asset:${ASSET_B}`
    await call(TOOL.updatePanel, {
      panel: 'hub1',
      version: panelOf(s, 'hub1').version,
      materials: [
        { id: 'r1', what: '打开相册', ref, segment: { start: '3:59', end: 260.5 } },
        { id: 'r2', what: '回填表格', ref, segment: { start: 900, end: 1200 }, doubt: '回填在 15:00 和 17:40 都有' },
      ],
    })
    const read = await call(TOOL.getPanels, { panels: ['hub1'] })
    expect(read.panels[0].materials).toMatchObject([
      { id: 'r1', segment: { start: 239, end: 260.5, text: '3:59.0–4:20.5（21.5 秒）' } },
      {
        id: 'r2',
        segment: { start: 900, end: 1200 },
        segmentProblem: '起止超出素材长度（素材长 18:29.5）',
        doubt: '回填在 15:00 和 17:40 都有',
      },
    ])
    const written = await call(TOOL.updatePanel, {
      panel: 'hub1',
      version: panelOf(s, 'hub1').version,
      materials: [
        { id: 'r1', what: '打开相册' },
        { id: 'r2', ref: `asset:${ASSET_A}` },
      ],
    })
    expect(written.panels[0].materials).toEqual([
      { id: 'r1', what: '打开相册', segment: '3:59.0–4:20.5（21.5 秒）' },
      { id: 'r2', what: '回填表格' },
    ])
    expect(panelOf(s, 'hub1').materials[1]).toMatchObject({ segment: null, doubt: '' })
    await expect(
      call(TOOL.updatePanel, {
        panel: 'hub1',
        version: panelOf(s, 'hub1').version,
        materials: [{ id: 'r3', what: '图', ref: 'project:a.png', segment: { start: 1, end: 2 } }],
      }),
    ).rejects.toThrow('起止只给素材库里的素材')
    await expect(
      call(TOOL.updatePanel, {
        panel: 'hub1',
        version: panelOf(s, 'hub1').version,
        materials: [{ id: 'r1', segment: { start: 'abc', end: 2 } }],
      }),
    ).rejects.toThrow('segment 要写 start 和 end')
    await call(TOOL.linkMaterial, { material: 'r2', ref, segment: { start: 240, end: 250 }, doubt: '' })
    expect(panelOf(s, 'hub1').materials[1]).toMatchObject({
      ref: { assetId: ASSET_B },
      segment: { start: 240, end: 250 },
    })
    await call(TOOL.linkMaterial, { material: 'r2', ref })
    expect(panelOf(s, 'hub1').materials[1]?.segment).toEqual({ start: 240, end: 250 })
  })

  it('口播句带录音段：写得进、读得出；改了几个错字留着，改多了去掉，表上改字一样', async () => {
    const { s, call } = started()
    const take = { assetId: `asset:${ASSET_B}`, start: '0:01.2', end: 3.4 }
    await call(TOOL.updatePanel, {
      panel: 'hub2',
      version: panelOf(s, 'hub2').version,
      lines: [{ text: '一边连接飞书云文档', take }, '多维表格'],
    })
    expect(panelOf(s, 'hub2').lines).toEqual([
      { id: expect.any(String), text: '一边连接飞书云文档', take: { assetId: ASSET_B, start: 1.2, end: 3.4 } },
      { id: expect.any(String), text: '多维表格' },
    ])
    const read = await call(TOOL.getPanels, { panels: ['hub2'] })
    expect(read.panels[0].lines[0].take).toEqual({ assetId: ASSET_B, start: 1.2, end: 3.4 })
    owner(s, [{ op: 'update_panel', id: 'hub2', lines: ['一边连接飞书云文挡。', '多维表格'] }])
    expect(panelOf(s, 'hub2').lines[0]?.take).toEqual({ assetId: ASSET_B, start: 1.2, end: 3.4 })
    const changed = await call(TOOL.updatePanel, {
      panel: 'hub2',
      version: panelOf(s, 'hub2').version,
      lines: ['另一边接上了全部的表格', '多维表格'],
    })
    expect(panelOf(s, 'hub2').lines[0]?.take).toBeUndefined()
    expect(changed.removed).toEqual(['分镜 hub2 的「另一边接上了全部的表格」已改字，原录音段已移除'])
    await expect(
      call(TOOL.updatePanel, {
        panel: 'hub2',
        version: panelOf(s, 'hub2').version,
        lines: [{ text: '多维表格', take: { assetId: ASSET_B, start: 5 } }],
      }),
    ).rejects.toThrow('take 要写 assetId、start 和 end')
    await expect(
      call(TOOL.updatePanel, {
        panel: 'hub2',
        version: panelOf(s, 'hub2').version,
        lines: [{ text: '多维表格', take: { assetId: ASSET_B, start: 5, end: 4 } }],
      }),
    ).rejects.toThrow('结束要晚于开始')
  })

  it('看历史、退回一版', async () => {
    const { s, call } = started()
    const first = panelOf(s, 'hub1').version
    await call(TOOL.updatePanel, { panel: 'hub1', version: first, visual: '新' })
    const history = await call(TOOL.history, { id: 'hub1' })
    expect(history.versions.map((item: { version: number; by: string }) => item.by)).toEqual(['助手', '助手'])
    expect(await call(TOOL.history, { id: 'hub1', version: first })).toMatchObject({ content: { visual: '深底点阵' } })
    await call(TOOL.revert, { id: 'hub1', to: first, version: panelOf(s, 'hub1').version })
    expect(panelOf(s, 'hub1').visual).toBe('深底点阵')
  })
  it('看历史：负责人在表上改过以后，写出这一版和助手上次写的那一版差在哪', async () => {
    const { s, call } = started()
    expect((await call(TOOL.history, { id: 'hub1' })).sinceYours).toBeUndefined()
    owner(s, [{ op: 'update_panel', id: 'hub1', version: panelOf(s, 'hub1').version, visual: '换成录屏' }])
    owner(s, [{ op: 'update_panel', id: 'hub1', version: panelOf(s, 'hub1').version, notes: '慢一点' }])
    const history = await call(TOOL.history, { id: 'hub1' })
    expect(history.sinceYours.yours).toBe(history.versions[0].version)
    expect(history.sinceYours.changes).toHaveLength(2)
    expect(history.sinceYours.changes[0]).toContain('→ 「换成录屏」')
    expect(history.sinceYours.changes[1]).toBe('备注 （空） → 「慢一点」')
  })

  it('文案：读得到、改得了，改了不动分镜；返回里写着没落进口播的句子', async () => {
    const { s, call } = started(true)
    expect(await call(TOOL.getStoryboard)).toMatchObject({ script: '' })
    expect((await call(TOOL.getStoryboard)).unplaced).toBeUndefined()
    const { version } = await call(TOOL.getStoryboard)
    await call(TOOL.updateStoryboard, { version, script: '你看我这个文件夹里\n现在有100多个产品图。我只需要一句话' })
    expect(s.service.board.panels).toEqual([])
    expect((await call(TOOL.getStoryboard)).unplaced).toHaveLength(3)
    const added = await call(TOOL.addPanels, {
      panels: [
        {
          lines: ['你看我这个文件夹里', '现在有100多个产品图。'],
          visual: '切到访达的商品图文件夹，说到“100多个”时数字弹出来',
          materials: [{ what: '文件夹截图', ref: 'project:reference/文件夹.png' }],
          notes: '快，一句一个画面',
        },
      ],
    })
    expect(added.unplaced).toEqual(['我只需要一句话'])
    expect(added.next).toBeUndefined()
    const board = await call(TOOL.getStoryboard)
    expect(board.panels[0]).toMatchObject({
      visual: expect.stringContaining('访达'),
      notes: '快，一句一个画面',
      materials: [{ what: '文件夹截图', ref: 'project:reference/文件夹.png' }],
    })
    await call(TOOL.addPanels, { panels: [{ lines: ['我只需要一句话'] }] })
    expect((await call(TOOL.getStoryboard)).unplaced).toBeUndefined()
  })

  it('总说明只留一句话指向开头『分镜数据模型』『主风格和底线』', () => {
    expect(mcpInstructions()).toContain('『分镜数据模型』')
    expect(mcpInstructions()).toContain('『主风格和底线』')
  })
  it('挪和删分镜', async () => {
    const { s, call } = started()
    await call(TOOL.addPanels, { panels: [{ id: 'b' }] })
    await call(TOOL.arrange, { action: 'move', id: 'b', after: null })
    expect(s.service.board.panels.map((panel) => panel.id)).toEqual(['b', 'hub1', 'hub2'])
    await call(TOOL.arrange, { action: 'remove', id: 'hub1' })
    expect(s.service.board.panels.map((panel) => panel.id)).toEqual(['b', 'hub2'])
    await expect(call(TOOL.arrange, { action: 'move', id: 'nope' })).rejects.toThrow('没有分镜 nope')
    await expect(call(TOOL.arrange, { action: 'mark_built', id: 'b' })).rejects.toThrow()
  })
})

describe('读到项目的工程', () => {
  it('get_storyboard 只从 .dfs/project.json 读项目，读不到写明原因', async () => {
    const { s, call } = started()
    writeFile(s.dir, 'video/hyperframes.json', '{}')
    writeFile(s.dir, 'video/index.html', '<html></html>')
    expect((await call(TOOL.getStoryboard)).engine.problem).toContain('没有项目')
    writeFile(s.dir, '.dfs/project.json', '{"id":"p","engine":"hyperframes","engineDir":"video"}')
    expect((await call(TOOL.getStoryboard)).engine).toEqual({
      engine: 'hyperframes',
      engineName: 'HyperFrames',
      dir: 'video',
    })
    writeFile(s.dir, '.dfs/project.json', '{"id":"p","engine":"remotion","engineDir":"remotion"}')
    expect((await call(TOOL.getStoryboard)).engine).toEqual({
      problem:
        '没有项目：.dfs/project.json 写的项目目录 remotion/ 不在；动手写样片、成片前请负责人在时间线里指定项目目录',
    })
  })
})

describe('用上素材时加进项目（0204）', () => {
  it('录音段、配图素材新用上的先加进项目才写；再用不再问；加不上时这次不写、回原因', async () => {
    const asked: string[][] = []
    let fail: string | null = null
    const s = setup({
      adopt: async (ids) => {
        asked.push([...ids])
        return fail ? { ok: false, error: fail } : { ok: true }
      },
    })
    agent(s, [structuredClone(HUB)])
    const tools = new StoryboardTools(s.service, TURN)
    const take = { assetId: ASSET_B, start: 1, end: 2 }
    const update = (lines: unknown[]) =>
      tools.call(TOOL.updatePanel, { panel: 'hub2', version: panelOf(s, 'hub2').version, lines })
    expect((await update([{ text: '一边连接飞书云文档', take }, '多维表格'])).isError).toBeFalsy()
    expect(asked).toEqual([[ASSET_B]])
    expect((await update([{ text: '一边连接飞书云文档', take: { ...take, end: 3 } }, '多维表格'])).isError).toBeFalsy()
    expect(asked).toEqual([[ASSET_B]])
    await tools.call(TOOL.updatePanel, {
      panel: 'hub1',
      version: panelOf(s, 'hub1').version,
      materials: [{ id: 'r2', what: '商品表' }],
    })
    expect(asked).toHaveLength(1)
    fail = '哈希对不上'
    const refused = await tools.call(TOOL.linkMaterial, { material: 'r2', ref: `asset:${ASSET_A}` })
    expect(refused.isError).toBe(true)
    expect((refused.content[0] as { text: string }).text).toBe('哈希对不上')
    expect(panelOf(s, 'hub1').materials[0]?.ref ?? null).toBeNull()
    const res = await s.app.fetch(
      new Request('http://127.0.0.1:4730/api/storyboard/ops', {
        method: 'POST',
        body: JSON.stringify({
          ops: [{ op: 'link_material', id: 'r2', ref: { kind: 'asset', assetId: ASSET_A } }],
        }),
      }),
    )
    expect(await res.json()).toMatchObject({ ok: false, error: '哈希对不上' })
    expect(asked.at(-1)).toEqual([ASSET_A])
  })
})
