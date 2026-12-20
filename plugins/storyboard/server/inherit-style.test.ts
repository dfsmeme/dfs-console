import { type HostProject, newProjectId } from '@dfs/contracts'
import { cleanTempDirs } from '@dfs/plugin-server/testing'
import { afterEach, describe, expect, it } from 'vitest'
import { openDatabase } from './db.ts'
import { StoryboardTools, TOOL } from './mcp.ts'
import { FakeHost, HUB, owner, STYLE_A, STYLE_B, STYLE_C, setup } from './testing.ts'

afterEach(cleanTempDirs)

const SINCE = Date.UTC(2026, 11, 1)
const DAY = 24 * 60 * 60 * 1000

function host() {
  return new FakeHost()
    .addStyle(STYLE_A, '深色粒子风', '深底')
    .addStyle(STYLE_B, '白纸', '白底')
    .addStyle(STYLE_C, '品牌', '红标', true)
}

function world() {
  const db = openDatabase(':memory:', SINCE)
  const fakes = host()
  const projects: HostProject[] = []
  const project = (at: number, name: string, style: object | null, listed = true) => {
    const id = newProjectId(at)
    if (listed) projects.push({ id, name, title: null, dir: null })
    const s = setup({ db, host: fakes, projectId: id })
    if (style) owner(s, [{ op: 'update_board', style }])
    return s
  }
  const open = (at: number, name: string) => {
    const s = project(at, name, null)
    s.service.inheritStyle(projects)
    return s
  }
  return { db, project, open, projects }
}

async function tools(s: ReturnType<typeof setup>) {
  const tool = new StoryboardTools(s.service, { threadId: 't1', turnId: 'u1' })
  const result = await tool.call(TOOL.getStoryboard, {})
  return JSON.parse((result.content[0] as { text: string }).text)
}

describe('新项目沿用上一个项目的主风格（0103）', () => {
  it('取按新建时间往前最近一个定过主风格的项目：主风格和品牌风格，标上来自哪个项目', () => {
    const w = world()
    w.project(SINCE - 3 * DAY, '001_old', { main: STYLE_B, styleIds: [] })
    w.project(SINCE + DAY, '002_phone_tips', { main: STYLE_A, styleIds: [STYLE_C], notes: '别闪' })
    w.project(SINCE + 2 * DAY, '003_blank', null)
    w.project(SINCE + 2.5 * DAY, '003_hidden', { main: STYLE_B }, false)
    w.project(SINCE + 5 * DAY, '005_later', { main: STYLE_B })
    const s = w.open(SINCE + 3 * DAY, '004_new')
    expect(s.service.board.style).toEqual({ main: STYLE_A, noMain: false, styleIds: [STYLE_C], notes: '' })
    expect(s.service.board.inheritedStyle).toMatchObject({ name: '002_phone_tips' })
    expect(s.service.board.panels).toEqual([])
  })

  it('沿用"不用主风格"', () => {
    const w = world()
    w.project(SINCE + DAY, '002', { main: STYLE_A })
    w.project(SINCE + 2 * DAY, '003', { noMain: true, styleIds: [STYLE_C] })
    const s = w.open(SINCE + 3 * DAY, '004')
    expect(s.service.board.style).toMatchObject({ main: null, noMain: true, styleIds: [STYLE_C] })
    expect(s.service.board.inheritedStyle).toMatchObject({ name: '003' })
  })

  it('一个都没定过时照旧不设，也不建分镜表', () => {
    const w = world()
    w.project(SINCE + DAY, '002', { notes: '只写了描述' })
    const s = w.open(SINCE + 3 * DAY, '004')
    expect(
      s.db.prepare('SELECT count(*) AS n FROM panel_boards WHERE project_id = ?').get(s.service.projectId),
    ).toEqual({ n: 0 })
    expect(s.service.board.inheritedStyle).toBeNull()
  })

  it('已有项目不动：在功能之前新建的、已经有分镜表的都不沿用', () => {
    const w = world()
    w.project(SINCE - 3 * DAY, '001', { main: STYLE_A })
    const before = w.open(SINCE - DAY, '002_before')
    expect(before.service.board.style.main).toBeNull()
    const used = w.project(SINCE + 2 * DAY, '003_used', null)
    owner(used, [HUB])
    w.project(SINCE + DAY, '002', { main: STYLE_B })
    used.service.inheritStyle(w.projects)
    expect(used.service.board.style.main).toBeNull()
    expect(used.service.board.inheritedStyle).toBeNull()
  })

  it('换了主风格、说了不用、点了确定，标记都清掉；只改别的照旧留着；不能写回去', () => {
    const w = world()
    w.project(SINCE + DAY, '002', { main: STYLE_A })
    const s = w.open(SINCE + 3 * DAY, '004')
    owner(s, [{ op: 'update_board', style: { ...s.service.board.style, notes: '再暗一点' } }])
    expect(s.service.board.inheritedStyle).not.toBeNull()
    owner(s, [{ op: 'update_board', inheritedStyle: { projectId: 'prj_x', name: '别处' } }])
    expect(s.service.board.inheritedStyle).toMatchObject({ name: '002' })
    owner(s, [{ op: 'update_board', style: { ...s.service.board.style, main: STYLE_B } }])
    expect(s.service.board.inheritedStyle).toBeNull()

    const t = w.open(SINCE + 4 * DAY, '005')
    owner(t, [{ op: 'update_board', inheritedStyle: null }])
    expect(t.service.board.inheritedStyle).toBeNull()
    expect(t.service.board.style.main).toBe(STYLE_B)
    expect(t.service.state('').inheritedStyle).toBeNull()

    const u = w.open(SINCE + 5 * DAY, '006')
    owner(u, [{ op: 'update_board', style: { ...u.service.board.style, main: null, noMain: true } }])
    expect(u.service.board.inheritedStyle).toBeNull()
  })

  it('get_storyboard 带上沿用的标记和要说的那句，不再要求先问；确认以后不带', async () => {
    const w = world()
    w.project(SINCE + DAY, '002_phone_tips', { main: STYLE_A })
    const s = w.open(SINCE + 3 * DAY, '004')
    await s.service.refreshStyles()
    const read = await tools(s)
    expect(read.mainStyleMissing).toBeUndefined()
    expect(read.mainStyle).toMatchObject({ styleId: STYLE_A, name: '深色粒子风' })
    expect(read.inherited).toContain('《002_phone_tips》')
    expect(read.inherited).toContain('沿用上个项目的主风格《深色粒子风》，要换在分镜表的『整份』里换')
    owner(s, [{ op: 'update_board', inheritedStyle: null }])
    expect((await tools(s)).inherited).toBeUndefined()
  })

  it('沿用"不用主风格"时那句写不用主风格；从来没定过时照旧先问', async () => {
    const w = world()
    w.project(SINCE + DAY, '002', { noMain: true })
    const s = w.open(SINCE + 3 * DAY, '004')
    const read = await tools(s)
    expect(read.inherited).toContain('沿用上个项目的设置：不用主风格')
    const fresh = world().open(SINCE + 3 * DAY, '009')
    const asked = await tools(fresh)
    expect(asked.inherited).toBeUndefined()
    expect(asked.mainStyleMissing).toBeDefined()
  })
})
