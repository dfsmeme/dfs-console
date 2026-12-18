import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AGY_DEFAULT_MODEL, type ModelOption, type ProviderStatus } from '../../shared/api.ts'
import { type Database, openDataDir } from '../db.ts'
import { EventHub } from '../events.ts'
import { FakeProvider, type FakeSession, tempDir } from '../testing.ts'
import { Conversations } from '../threads/conversations.ts'
import { cheapestModel, lowestEffort } from './cheapest.ts'
import { cleanTitle, readModelTitle, TITLE_MATERIAL_MAX, titlePrompt } from './prompt.ts'
import { ThreadTitles, wantsAutoTitle } from './thread-titles.ts'
import { type TitleBackends, Titler, vendorOrder } from './titler.ts'

function model(id: string, efforts: string[] = ['low', 'medium', 'high']): ModelOption {
  return { id, name: id, description: null, efforts, defaultEffort: null, fast: false, ultracode: false }
}

describe('最便宜的模型', () => {
  it('Codex 认 luna、mini，取版本最新的、推理强度最低的', () => {
    const models = ['gpt-6.3-astra', 'gpt-6-sol', 'gpt-5.6-luna', 'gpt-6-luna', 'gpt-6.1-terra'].map((id) => model(id))
    expect(cheapestModel('codex', models)).toEqual({ model: 'gpt-6-luna', effort: 'low' })
    expect(cheapestModel('codex', [model('gpt-5.4-mini', ['medium', 'none'])])).toEqual({
      model: 'gpt-5.4-mini',
      effort: 'none',
    })
    expect(cheapestModel('codex', [model('gpt-6-sol')])).toBeNull()
  })

  it('Gemini 认 hydrogen、flash-lite，不取编排者；mini 不会认到 gemini 上', () => {
    const models = ['gemini-4-neon', 'gemini-4-hydrogen', 'gemini-pro-orchestrator-neon'].map((id) => model(id))
    expect(cheapestModel('antigravity', models)).toEqual({ model: 'gemini-4-hydrogen', effort: 'low' })
    expect(cheapestModel('antigravity', [model('gemini-3.5-flash-lite')])?.model).toBe('gemini-3.5-flash-lite')
    expect(cheapestModel('codex', [model('gemini-4-neon')])).toBeNull()
    expect(lowestEffort(['high', 'low', 'medium'])).toBe('low')
    expect(lowestEffort([])).toBeNull()
  })

  it('跟着会话的那家；别的先 Codex 再 Gemini', () => {
    expect(vendorOrder('codex')).toEqual(['codex'])
    expect(vendorOrder('antigravity')).toEqual(['antigravity'])
    expect(vendorOrder('claude')).toEqual(['codex', 'antigravity'])
    expect(vendorOrder('pi')).toEqual(['codex', 'antigravity'])
  })
})

describe('提示词和回来的标题', () => {
  it('按会话的语言写，写项目名让它别写，材料截到 2000 字，带卡片和第一条回复', () => {
    const prompt = titlePrompt({
      language: 'zh',
      project: '007_iphone_teardown',
      message: 'x'.repeat(TITLE_MATERIAL_MAX + 50),
      cards: ['镜头 3'],
      reply: '已经改好',
    })
    expect(prompt).toContain('「007_iphone_teardown」')
    expect(prompt).toContain('- 镜头 3')
    expect(prompt).toContain('已经改好')
    expect(prompt).not.toContain('x'.repeat(TITLE_MATERIAL_MAX + 1))
    expect(titlePrompt({ language: 'en', project: 'p', message: 'hi', cards: [] })).toContain('Write a title')
  })

  it('去掉首尾的引号、书名号和句号，合成一行；空的、太长的、字段不对的都不要', () => {
    expect(cleanTitle('「片头动效\n三个方案」。')).toBe('片头动效 三个方案')
    expect(cleanTitle('"Battery curve labels."')).toBe('Battery curve labels')
    expect(cleanTitle('  ')).toBeNull()
    expect(cleanTitle('x'.repeat(201))).toBeNull()
    expect(readModelTitle('{"title":"《开场》","needsRefinement":false}')).toEqual({
      title: '开场',
      needsRefinement: false,
    })
    expect(readModelTitle('前面有话 {"title":"开场","needsRefinement":true}')).toEqual({
      title: '开场',
      needsRefinement: true,
    })
    expect(readModelTitle({ title: '开场' })).toBeNull()
    expect(readModelTitle('不是 JSON')).toBeNull()
  })
})

const PROJECT = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'

function codexStatus(extra: Partial<ProviderStatus> = {}): ProviderStatus {
  return {
    id: 'codex',
    name: 'Codex',
    enabled: true,
    installed: true,
    executable: '/bin/codex',
    version: '1',
    loggedIn: true,
    account: null,
    models: [model('gpt-6-sol'), model('gpt-6-luna')],
    defaultModel: null,
    problem: null,
    checkedAt: 0,
    advisory: null,
    update: null,
    ...extra,
  }
}

interface Pending {
  vendor: string
  prompt: string
  resolve: (value: unknown) => void
  reject: (error: Error) => void
}

describe('什么时候起标题', () => {
  let db: Database
  let data: ReturnType<typeof tempDir>
  let provider: FakeProvider
  let agy: FakeProvider
  let conversations: Conversations
  let titles: ThreadTitles
  let enabled: boolean
  let statuses: Record<string, ProviderStatus | null>
  let pending: Pending[]
  let logs: string[]

  beforeEach(() => {
    data = tempDir()
    db = openDataDir(data.dir)
    provider = new FakeProvider()
    agy = new FakeProvider()
    Object.assign(agy, { id: 'antigravity', newSessionId: () => null })
    conversations = new Conversations({
      db,
      hub: new EventHub(),
      providers: [provider, agy],
      projects: { resolve: (id: string) => ({ id, name: 'video', path: 'video', dir: '/work/video' }) as never },
    })
    enabled = true
    statuses = { codex: codexStatus(), antigravity: null }
    pending = []
    logs = []
    const call = (vendor: string) => (request: { prompt: string }) =>
      new Promise<never>((resolve, reject) => {
        pending.push({ vendor, prompt: request.prompt, resolve: resolve as (value: unknown) => void, reject })
      })
    const backends: TitleBackends = {
      status: async (vendor) => statuses[vendor] ?? null,
      codex: call('codex'),
      agy: call('antigravity'),
    }
    const titler = new Titler({
      backends,
      enabled: () => enabled,
      workDir: `${data.dir}/titles`,
      log: (line) => logs.push(line),
    })
    titles = new ThreadTitles({ conversations, titler, projectName: () => 'video', failedText: () => '没能起标题' })
  })

  afterEach(async () => {
    await conversations.shutdown()
    db.close()
    data.remove()
  })

  async function create(text = '参考 https://www.motionsites.ai/hero 做开场') {
    const thread = await conversations.create(PROJECT, {
      provider: 'claude',
      model: 'haiku',
      permissionMode: 'supervised',
      text,
    })
    return { thread, session: provider.sessions.at(-1) as FakeSession }
  }

  const answer = (title: string, needsRefinement = false) => JSON.stringify({ title, needsRefinement })

  async function next() {
    for (let i = 0; i < 50 && !pending.length; i++) await new Promise((resolve) => setTimeout(resolve, 5))
    const item = pending.shift()
    if (!item) throw new Error('no title request')
    return item
  }

  it.each(['completed', 'interrupted'] as const)(
    'Antigravity 先用规则标题，仅首轮成功后使用实际会话给的清单 %s',
    async (status) => {
      const thread = await conversations.create(PROJECT, {
        provider: 'antigravity',
        model: AGY_DEFAULT_MODEL,
        permissionMode: 'supervised',
        text: '首条消息',
      })
      const session = agy.sessions[0] as FakeSession
      session.ctx.sink.providerSession('business')
      session.ctx.sink.providerModel?.('different', 'gemini-4-carbon')
      expect(conversations.store.get(thread.id)).toMatchObject({
        model: AGY_DEFAULT_MODEL,
        providerSessionId: 'business',
      })
      session.ctx.sink.providerModel?.('business', 'gemini-4-neon')
      expect(conversations.store.get(thread.id)).toMatchObject({
        model: 'gemini-4-neon',
        providerSessionId: 'business',
        titleSource: 'rule',
      })
      statuses.antigravity = codexStatus({ id: 'antigravity', models: [model('gemini-4-hydrogen')] })
      expect(pending).toEqual([])
      expect(logs).toEqual([])
      session.ctx.sink.turnEnded(status === 'completed' ? { status } : { status, reason: null })
      if (status === 'completed') {
        const request = await next()
        expect(request.vendor).toBe('antigravity')
        expect(request.prompt).toContain('首条消息')
        request.resolve(answer('开场动效设计'))
      }
      await titles.idle()
      expect(pending).toEqual([])
      expect(conversations.store.get(thread.id)?.titleSource).toBe(status === 'completed' ? 'auto' : 'rule')
    },
  )

  it('先是规则的标题、发消息不等它，回来以后换成模型起的、记自动', async () => {
    const { thread } = await create()
    expect(thread).toMatchObject({ title: '参考 做开场 · motionsites.ai', titleSource: 'rule' })
    const request = await next()
    expect(request.vendor).toBe('codex')
    request.resolve(answer('「Hero 开场动效」'))
    await titles.idle()
    expect(conversations.store.get(thread.id)).toMatchObject({ title: 'Hero 开场动效', titleSource: 'auto' })
  })

  it('模型回来之前负责人改了名，留负责人的', async () => {
    const { thread } = await create()
    const request = await next()
    conversations.rename(thread.id, '我自己的')
    request.resolve(answer('开场动效'))
    await titles.idle()
    expect(conversations.store.get(thread.id)).toMatchObject({ title: '我自己的', titleSource: 'owner' })
  })

  it('看不出主题时第一轮结束后带上回复再起一次，之后不再自动改', async () => {
    const { thread, session } = await create('看看这个')
    ;(await next()).resolve(answer('看看这个', true))
    await titles.idle()
    session.ctx.sink.item('a1', { type: 'assistant', text: '这是一个电池续航测试的分镜', streaming: false })
    session.ctx.sink.turnEnded({ status: 'completed' })
    const refine = await next()
    expect(refine.prompt).toContain('这是一个电池续航测试的分镜')
    refine.resolve(answer('电池续航测试分镜'))
    await titles.idle()
    expect(conversations.store.get(thread.id)?.title).toBe('电池续航测试分镜')
    await conversations.send(thread.id, '再来')
    session.ctx.sink.turnEnded({ status: 'completed' })
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(pending).toHaveLength(0)
  })

  it('失败、回的不是 JSON、没有能用的一家时留规则的标题，日志一行原因', async () => {
    const first = await create()
    ;(await next()).reject(new Error('unauthorized'))
    await titles.idle()
    expect(conversations.store.get(first.thread.id)?.titleSource).toBe('rule')
    const second = await create()
    ;(await next()).resolve('随便说说')
    await titles.idle()
    expect(conversations.store.get(second.thread.id)?.titleSource).toBe('rule')
    statuses.codex = codexStatus({ loggedIn: false })
    const third = await create()
    await titles.idle()
    expect(conversations.store.get(third.thread.id)?.titleSource).toBe('rule')
    expect(pending).toHaveLength(0)
    expect(logs).toHaveLength(3)
    expect(logs[0]).toContain('unauthorized')
  })

  it('Codex 不能用时 Claude 的会话用 Gemini', async () => {
    statuses.codex = null
    statuses.antigravity = { ...codexStatus(), id: 'antigravity', models: [model('gemini-4-hydrogen')] }
    await create()
    expect((await next()).vendor).toBe('antigravity')
  })

  it('关掉开关不起；子会话、编排者给了标题的、小会话不起', async () => {
    enabled = false
    await create()
    await titles.idle()
    expect(pending).toHaveLength(0)
    expect(wantsAutoTitle({ parentId: 'thr_x', titleSource: 'rule', audience: null })).toBe(false)
    expect(wantsAutoTitle({ parentId: null, titleSource: 'agent', audience: null })).toBe(false)
    expect(wantsAutoTitle({ parentId: null, titleSource: 'rule', audience: 'mini' })).toBe(false)
    expect(wantsAutoTitle({ parentId: null, titleSource: 'rule', audience: null })).toBe(true)
  })

  it('重新起标题不看来源、覆盖，记自动；起不出来报错、标题不变', async () => {
    enabled = false
    const { thread } = await create()
    conversations.rename(thread.id, '负责人的')
    const retitled = titles.retitle(thread.id)
    ;(await next()).resolve(answer('开场动效'))
    expect(await retitled).toMatchObject({ ok: true, thread: { title: '开场动效', titleSource: 'auto' } })
    const failed = titles.retitle(thread.id)
    ;(await next()).reject(new Error('timeout'))
    expect(await failed).toEqual({ ok: false, error: '没能起标题' })
    expect(conversations.store.get(thread.id)?.title).toBe('开场动效')
  })
})
