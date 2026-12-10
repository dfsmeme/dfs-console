import { describe, expect, it } from 'vitest'
import { ProjectNames, projectLabel } from './projects.ts'

const A = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAA'
const B = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAB'
const C = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAC'

describe('项目在素材里叫什么', () => {
  it('有标题时标题是主名，目录名作次要', () => {
    expect(projectLabel({ name: '901_r8_temp', title: '评审八 原声和素材的临时片' })).toEqual({
      name: '评审八 原声和素材的临时片',
      dir: '901_r8_temp',
    })
  })

  it('没有标题、标题是空的、或者就是默认的"编号 短名"时照旧用目录名', () => {
    expect(projectLabel({ name: '003_editor_tour' })).toEqual({ name: '003_editor_tour', dir: null })
    expect(projectLabel({ name: '003_editor_tour', title: null })).toEqual({ name: '003_editor_tour', dir: null })
    expect(projectLabel({ name: '003_editor_tour', title: '  ' })).toEqual({ name: '003_editor_tour', dir: null })
    expect(projectLabel({ name: '003_ai_meeting', title: '003 ai_meeting' })).toEqual({
      name: '003_ai_meeting',
      dir: null,
    })
  })

  it('从工作台的 /host/projects 取标题；按标题或目录名都找得到项目', async () => {
    const names = new ProjectNames({
      hostUrl: 'http://host',
      token: 't',
      fetch: async () =>
        new Response(
          JSON.stringify({
            projects: [
              { id: A, name: '002_city_walk', title: '002 城市漫步' },
              { id: B, name: '003_editor_tour' },
              { id: C, name: '004_claude', title: '004 claude' },
            ],
          }),
        ),
    })
    const labelOf = await names.lookup()
    expect(labelOf(A)).toEqual({ name: '002 城市漫步', dir: '002_city_walk' })
    expect(labelOf(B)).toEqual({ name: '003_editor_tour', dir: null })
    expect(labelOf('prj_gone')).toBeNull()
    expect(names.findByName('城市')).toEqual([A])
    expect(names.findByName('002_city')).toEqual([A])
    expect(names.findByName(B)).toEqual([B])
    expect(names.findByName('claude')).toEqual([C])
  })

  it('最近一次读到了项目列表才算知道名字：连不上、回的不对、单独运行（没有地址或令牌）都算读不出来', async () => {
    let answer: () => Promise<Response> = async () => new Response(JSON.stringify({ projects: [{ id: A, name: 'a' }] }))
    let clock = 0
    const names = new ProjectNames({ hostUrl: 'http://host', token: 't', fetch: () => answer(), now: () => clock })
    expect(names.known).toBe(false)
    await names.refresh()
    expect(names.known).toBe(true)
    for (const failing of [
      async () => {
        throw new TypeError('fetch failed')
      },
      async () => new Response('nope', { status: 502 }),
      async () => new Response(JSON.stringify({ wrong: true })),
    ]) {
      answer = failing
      clock += 20_000
      await names.refresh()
      expect(names.known).toBe(false)
      expect(names.label(A)).toEqual({ name: 'a', dir: null })
    }
    answer = async () => new Response(JSON.stringify({ projects: [] }))
    clock += 20_000
    await names.refresh()
    expect(names.known).toBe(true)
    expect(names.label(A)).toBeNull()
    for (const options of [
      { hostUrl: null, token: 't' },
      { hostUrl: 'http://host', token: null },
    ]) {
      const alone = new ProjectNames({ ...options, fetch: () => answer() })
      await alone.refresh()
      expect(alone.known).toBe(false)
    }
  })
})
