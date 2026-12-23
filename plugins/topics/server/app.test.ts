import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import {
  PLUGIN_CALLER_HEADER,
  PLUGIN_PROJECT_HEADER,
  PROJECT_DELETE_HEADER,
  TopicBriefResponse,
  topicBriefPath,
} from '@dfs/contracts'
import { WorkTracker } from '@dfs/plugin-server/work'
import { describe, expect, it, vi } from 'vitest'
import { createApp, type ProjectSource } from './app.ts'
import { Bench } from './bench.ts'
import { Collector } from './collector.ts'
import { callTool, listTools, type McpDeps, TOOL } from './mcp.ts'
import { Notes } from './notes.ts'
import { A1, A2, entry, OUTLINES, P1, P2, project, store, tempDir } from './testing.ts'

function setup(projects = [project(P1, 'AI 工具实测'), project(P2, '另一个')]) {
  const all = store()
  const notes = new Notes(all.db)
  const library = {
    briefs: async (ids: readonly string[]) => ({
      ok: true as const,
      assets: Object.fromEntries(
        ids.flatMap((id) =>
          id === A1
            ? [[id, { name: '封面.png', mimeType: 'image/png' }]]
            : id === A2
              ? [[id, { name: '声音.mp3', mimeType: 'audio/mpeg' }]]
              : [],
        ),
      ),
    }),
    thumbnail: async () => new Response('图'),
  }
  const host = {
    projects: async () => projects,
    threadState: async () => 'running',
    library,
  } as unknown as McpDeps['host'] & ProjectSource
  const app = createApp({
    leads: all.leads,
    topics: all.topics,
    notes,
    host,
    work: new WorkTracker(),
    hosted: true,
    read: async () => [],
    collector: new Collector({
      leads: all.leads,
      now: () => all.clock.now,
      read: async () => [entry('会议记录工具更新识别模型', 'https://x.example/1')],
      screen: async (leads) => ({
        ok: true,
        results: leads.map(({ id }) => ({ id, recommend: true, reason: '理由', angle: '角度', sameAs: null })),
      }),
    }),
  })
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await app.request(`/api/${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return { status: res.status, body: JSON.parse(await res.text()) }
  }
  const bench = new Bench({ browser: () => null })
  const tool = async (
    name: string,
    args: object = {},
    projectId: string | null = P1,
    threadId: string | null = null,
    deps: Partial<McpDeps> = {},
  ) => {
    const result = await callTool({ ...all, notes, host, bench, ...deps }, name, args, projectId, threadId)
    return {
      error: result.isError === true,
      text: result.content.map((part) => ('text' in part ? part.text : '')).join(''),
    }
  }
  return { ...all, notes, host, call, tool, projects }
}

describe('页面接口', () => {
  it('从信息源到确认选题', async () => {
    const { call, collectorDone } = {
      ...setup(),
      collectorDone: () => new Promise((resolve) => setTimeout(resolve, 20)),
    }
    expect((await call('POST', 'leads/collect')).body).toMatchObject({ ok: false })
    expect((await call('POST', 'sources', { name: '', url: 'file:///etc/passwd' })).body).toMatchObject({ ok: false })
    expect((await call('POST', 'sources', { name: '', url: 'https://a.example/feed' })).body).toEqual({ ok: true })
    expect((await call('POST', 'sources', { name: '', url: 'https://a.example/feed' })).body).toMatchObject({
      reason: 'taken',
    })
    await call('POST', 'leads/collect')
    await collectorDone()
    const { body } = await call('GET', 'leads')
    expect(body.leads).toHaveLength(1)
    expect((await call('GET', 'topics')).body.topics).toEqual([])
    const lead = body.leads[0].id
    expect(
      (await call('POST', `leads/${lead}/confirm`, { projectId: 'prj_01KD0000000000000000000009' })).body,
    ).toMatchObject({ reason: 'missing' })
    expect((await call('POST', `leads/${lead}/confirm`, { projectId: P1 })).body).toMatchObject({
      ok: true,
      value: { projectId: P1 },
    })
    expect((await call('GET', 'topics')).body).toMatchObject({
      topics: [{ projectId: P1, projectName: 'AI 工具实测' }],
      projects: [{ taken: true }, { taken: false }],
    })
  })

  it('补充内容认出链接，素材要是图片或视频，没选定不收', async () => {
    const { call, topics } = setup()
    await call('POST', `topics/${P1}`, { title: '实测', brief: '要求' })
    const ids = topics.submitOutlines(P1, 1, OUTLINES, 'news')
    const send = (body: object) => call('POST', `topics/${P1}/supplements`, { outline: ids[0], ...body })
    expect((await send({ text: '看这个' })).body).toMatchObject({ reason: 'unselected' })
    await call('POST', `topics/${P1}/select`, { revision: 2, outline: ids[0] })
    expect((await send({})).body).toMatchObject({ reason: 'invalid' })
    expect((await send({ assets: [A2] })).body).toMatchObject({ reason: 'invalid' })
    await send({ text: '参考 https://x.example/a，讲价格' })
    const { body } = await send({ text: '客户标志', assets: [A1] })
    expect(body.value.materials).toMatchObject([
      { kind: 'link', url: 'https://x.example/a', state: 'pending', origin: 'supplement' },
      { kind: 'image', assetId: A1, given: '封面.png\n客户标志' },
    ])
  })

  it('记下交出去的会话和它在不在做', async () => {
    const { call } = setup()
    const job = { kind: 'outlines', threadId: 'thr_1', title: '写大纲', link: '/c/thr_1' }
    expect((await call('POST', `topics/${P1}/jobs`, job)).body).toMatchObject({ reason: 'missing' })
    await call('POST', `topics/${P1}`, { title: '实测', brief: '要求' })
    expect((await call('POST', `topics/${P1}/jobs`, { ...job, link: '//evil.example' })).body.ok).toBe(false)
    await call('POST', `topics/${P1}/jobs`, job)
    expect((await call('GET', `topics/${P1}/jobs`)).body.jobs).toMatchObject([{ ...job, state: 'running' }])
  })

  it('版本旧了时退回最新内容', async () => {
    const { call } = setup()
    await call('POST', `topics/${P1}`, { title: '实测', brief: '要求' })
    await call('PATCH', `topics/${P1}`, { revision: 1, brief: '新要求' })
    expect((await call('PATCH', `topics/${P1}`, { revision: 1, brief: '旧页面写的' })).body).toMatchObject({
      ok: false,
      reason: 'stale',
      topic: { brief: '新要求', revision: 2 },
    })
  })

  it('简报只给看得到这个项目的，没有时是空', async () => {
    const { call, topics, projects } = setup()
    const path = topicBriefPath(P1 as never).replace(/^api\//, '')
    expect((await call('GET', path)).body).toEqual({ brief: null })
    topics.create(P1, '实测', '要求')
    const [id] = topics.submitOutlines(P1, 1, OUTLINES, 'news')
    expect((await call('GET', path)).body).toEqual({ brief: null })
    topics.select(P1, 2, id ?? '')
    const own = { [PLUGIN_CALLER_HEADER]: 'storyboard', [PLUGIN_PROJECT_HEADER]: P1 }
    expect(TopicBriefResponse.parse((await call('GET', path, undefined, own)).body).brief?.outline.id).toBe(id)
    expect((await call('GET', path, undefined, { ...own, [PLUGIN_PROJECT_HEADER]: P2 })).status).toBe(403)
    expect((await call('GET', 'brief?project=x')).status).toBe(400)
    projects.shift()
    expect((await call('GET', path)).body).toEqual({ brief: null })
  })

  it('删项目时连同选题一起删', async () => {
    const { call, topics } = setup()
    topics.create(P1, '实测', '要求')
    const ask = (action: string) =>
      call('POST', 'project-delete', { projectId: P1, action }, { [PROJECT_DELETE_HEADER]: '1' })
    expect((await ask('check')).body.deletes).toHaveLength(1)
    expect(topics.has(P1)).toBe(true)
    await ask('apply')
    expect(topics.has(P1)).toBe(false)
  })
})

describe('给助手的工具', () => {
  it('没有确认线索和选定大纲的工具', () => {
    expect(listTools().map((tool) => tool.name)).toEqual(Object.values(TOOL))
    expect(Object.values(TOOL).join(' ')).not.toMatch(/confirm|select/)
  })

  it('没选定时只能写大纲，选定后能存资料和处理补充', async () => {
    const { tool, topics } = setup()
    expect((await tool(TOOL.topic)).error).toBe(true)
    topics.create(P1, '实测', '要求')
    const wrote = await tool(TOOL.submit, { revision: 1, kind: 'tutorial', outlines: OUTLINES })
    expect(wrote.error).toBe(false)
    const outline = topics.view(P1)?.outlines[0]?.id ?? ''
    const material = { outline, kind: 'text', text: '结论' }
    expect((await tool(TOOL.material, material)).error).toBe(true)
    expect((await tool(TOOL.search, { query: '离线' })).error).toBe(true)
    topics.select(P1, 2, outline)
    expect((await tool(TOOL.material, material)).error).toBe(false)
    expect((await tool(TOOL.material, { ...material, kind: 'video', assetId: A1 })).error).toBe(true)
    expect((await tool(TOOL.material, { ...material, kind: 'image', assetId: A1 })).error).toBe(false)
    const [id] = topics.addMaterials(P1, outline, [
      { origin: 'supplement', state: 'pending', kind: 'text', text: '', given: '离线', by: 'owner' },
    ])
    expect((await tool(TOOL.supplement, { id, revision: 1, used: true, note: '第二段' })).error).toBe(true)
    expect((await tool(TOOL.supplement, { id, revision: 1, used: true, text: '支持离线', note: '第二段' })).error).toBe(
      false,
    )
    const read = JSON.parse((await tool(TOOL.topic, { purpose: 'research' })).text)
    expect(read).toMatchObject({
      selected: outline,
      materials: [{ state: 'used' }, { assetId: A1 }, { note: '第二段' }],
    })
    expect((await tool(TOOL.open, { outline, url: 'https://x.example', goal: '看价格' })).error).toBe(true)
  })

  it('做片子和封面的会话只读到选定的大纲和采用的资料，取材的会话读得到全部', async () => {
    const { tool, topics } = setup()
    topics.create(P1, '实测', '要求')
    const outlines = topics.submitOutlines(P1, 1, OUTLINES, 'news')
    expect((await tool(TOOL.topic)).text).not.toContain('要求')
    topics.select(P1, 2, outlines[0] ?? '')
    topics.addMaterials(P1, outlines[0] ?? '', [
      { origin: 'supplement', state: 'pending', kind: 'text', text: '', given: '待处理的原文', by: 'owner' },
      {
        origin: 'supplement',
        state: 'dropped',
        kind: 'text',
        text: '',
        given: '舍弃的原文',
        note: '过时',
        by: 'owner',
      },
      {
        origin: 'supplement',
        state: 'used',
        kind: 'text',
        text: '提取的结论',
        given: '采用的原话',
        note: '第二段',
        by: 'owner',
      },
    ])
    const cover = await tool(TOOL.topic, {}, P1, 'thr_cover')
    expect(cover.text).toContain('提取的结论')
    for (const hidden of ['待处理的原文', '舍弃的原文', '采用的原话', '过时', OUTLINES[1]?.title ?? ''])
      expect(cover.text).not.toContain(hidden)
    topics.setJob(P1, { kind: 'research', threadId: 'thr_research', title: '取材', link: '/c/1' })
    topics.setJob(P1, { kind: 'outlines', threadId: 'thr_outlines', title: '大纲', link: '/c/2' })
    const research = await tool(TOOL.topic, {}, P1, 'thr_research')
    expect(research.text).toContain('待处理的原文')
    expect(research.text).toContain('舍弃的原文')
    expect((await tool(TOOL.topic, { purpose: 'research' }, P1, 'thr_cover')).text).toContain('待处理的原文')
    const writing = await tool(TOOL.topic, {}, P1, 'thr_outlines')
    expect(writing.text).toContain(OUTLINES[1]?.title)
    expect(writing.text).not.toContain('提取的结论')
    topics.create(P2, '另一个选题', '别的要求')
    const others = topics.submitOutlines(P2, 1, OUTLINES, 'news')
    topics.select(P2, 2, others[0] ?? '')
    const other = await tool(TOOL.topic, {}, P2, 'thr_research')
    expect(JSON.parse(other.text)).toMatchObject({ title: '另一个选题', materials: [] })
    topics.select(P1, topics.view(P1)?.revision ?? 0, outlines[1] ?? '')
    const again = await tool(TOOL.topic, {}, P1, 'thr_cover')
    expect(again.text).not.toContain('提取的结论')
    expect(JSON.parse(again.text)).toMatchObject({ outline: { id: outlines[1] }, materials: [] })
  })

  it('本机网页的实测存得进资料；资料没存上时说清录屏在哪，再交一次能补上', async () => {
    const { tool, topics, host } = setup()
    topics.create(P1, '实测', '要求')
    const [outline = '', other = ''] = topics.submitOutlines(P1, 1, OUTLINES, 'tutorial')
    topics.select(P1, 2, outline)
    const dir = tempDir()
    const file = path.join(dir, 'research', '录屏.mp4')
    mkdirSync(path.dirname(file))
    writeFileSync(file, '画面')
    const done = vi.fn(async () => {})
    let saved = () => {}
    const deps = {
      host: {
        ...host,
        project: async () => project(P1, 'AI 工具实测', dir),
        saveRecording: async () => {
          saved()
          return A1
        },
      } as unknown as McpDeps['host'],
      bench: {
        outlineOf: () => outline,
        finish: async () => ({
          file,
          test: { goal: '能点', url: 'http://127.0.0.1:3000/a', conclusion: '能', passed: true, seconds: 3, steps: [] },
        }),
        done,
      } as unknown as Bench,
    }
    const args = { test: 'tst_1', name: '本机页面', results: ['打开'], conclusion: '能', passed: true }
    const finish = () => tool(TOOL.finish, args, P1, null, deps)
    saved = () => topics.select(P1, topics.view(P1)?.revision ?? 0, other)
    const refused = await finish()
    expect(refused.error).toBe(true)
    expect(refused.text).toContain(A1)
    expect(refused.text).toContain('不用重录')
    expect(existsSync(file)).toBe(true)
    expect(done).not.toHaveBeenCalled()
    topics.select(P1, topics.view(P1)?.revision ?? 0, outline)
    saved = () => {}
    expect((await finish()).error).toBe(false)
    expect(done).toHaveBeenCalledOnce()
    expect(existsSync(file)).toBe(false)
    expect(topics.view(P1)?.materials).toMatchObject([
      { kind: 'recording', assetId: A1, url: null, test: { url: 'http://127.0.0.1:3000/a' } },
    ])
    const brief = topics.brief(P1)?.materials[0]
    expect(brief).toMatchObject({ kind: 'recording', assetId: A1 })
    expect(brief?.text).toContain('http://127.0.0.1:3000/a')
    expect(brief?.url).toBeUndefined()
  })

  it('实测只能在网页和桌面软件里选一个', async () => {
    const { tool, topics } = setup()
    topics.create(P1, '实测', '要求')
    const [outline = ''] = topics.submitOutlines(P1, 1, OUTLINES, 'tutorial')
    topics.select(P1, 2, outline)
    const open = (target: object) => tool(TOOL.open, { outline, goal: '能算', ...target })
    expect((await open({})).text).toContain('只能写一个')
    expect((await open({ url: 'https://x.example', app: 'Calculator' })).text).toContain('只能写一个')
  })

  it('只作用于会话自己的项目', async () => {
    const { tool, topics } = setup()
    topics.create(P1, '实测', '要求')
    expect((await tool(TOOL.topic, {}, null)).error).toBe(true)
    expect((await tool(TOOL.topic, {}, P2)).error).toBe(true)
    expect((await tool(TOOL.topic, {}, 'prj_01KD0000000000000000000009')).error).toBe(true)
    expect((await tool('select_outline')).error).toBe(true)
  })
})
