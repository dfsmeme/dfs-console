import { assetSource } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { HandoffCardInput } from '../../shared/api.ts'
import { type Database, openDataDir } from '../db.ts'
import { EventHub } from '../events.ts'
import type { ToolList } from '../plugins/agent-tools.ts'
import { FakeProvider, type FakeSession, tempDir, until } from '../testing.ts'
import type { FreshCard } from './asset-cards.ts'
import { CardsBlocked, Conversations, ThreadError } from './conversations.ts'

const PROJECT = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
const VOICE = 'ast_01JD0000000000000000000001'
const OTHER = 'ast_01JD0000000000000000000002'

const FRESH = [
  '素材库里的素材「12月14日(1).mp3」',
  `- 素材 ID：${VOICE}`,
  '- 还没加到这个项目',
  '- 要听里面说了什么：`assets/transcribe_asset`（还在转时用同样的参数再调）',
  '- 要详情：`assets/get_asset`',
  '- 定了要用进剪辑工程：`editor/add_asset`',
].join('\n')

let db: Database
let data: ReturnType<typeof tempDir>
let provider: FakeProvider
let conversations: Conversations
let fresh: Map<string, FreshCard>
let lists: Map<string, ToolList>
let broken: Set<string>
let asked: { projectId: string; id: string }[]
let forgotten: string[]
let servers: string[]
let gate: Promise<void> | null
let started: string[][]

function make(target: FakeProvider = provider) {
  return new Conversations({
    db,
    hub: new EventHub(),
    providers: [target],
    projects: { resolve: (id: string) => ({ id, name: 'video', path: 'video', dir: '/work/video' }) as never },
    retryDelays: [5],
    threadFiles: {
      dirFor: (threadId) => `/cache/assets/threads/${threadId}`,
      forget: async (threadId) => {
        forgotten.push(threadId)
      },
      sweep: async () => {},
    },
    cards: {
      fresh: async (projectId, source) => {
        const id = source.params.asset as string
        asked.push({ projectId, id })
        await gate
        return fresh.get(id) ?? { ok: false, error: '素材库里已经没有这个素材', gone: true }
      },
    },
    tools: {
      serversFor: () => servers.map((name) => ({ name, url: '', headers: {} })),
      toolsFor: async (_thread, _project, servers, start) => {
        started.push([...(start ?? [])])
        return new Map(servers.map((server) => [server, lists.get(server) ?? { ok: false, error: '没有' }]))
      },
      listFailed: (threadId, server) => broken.has(`${threadId}/${server}`),
      pluginOf: (name) => ({ id: name.split('/')[0] as string, name: { zh: '素材', en: 'Assets' } }),
    },
  })
}

function card(text: string, source = assetSource(VOICE)): HandoffCardInput {
  return { source, title: '素材 · 12月14日(1).mp3', text }
}

beforeEach(() => {
  data = tempDir()
  db = openDataDir(data.dir)
  provider = new FakeProvider()
  fresh = new Map([[VOICE, { ok: true, title: '素材 · 12月14日(1).mp3', text: FRESH }]])
  lists = new Map([
    ['assets', { ok: true, tools: new Set(['get_asset', 'transcribe_asset']) }],
    ['editor', { ok: true, tools: new Set(['add_asset']) }],
  ])
  broken = new Set()
  asked = []
  forgotten = []
  servers = ['assets', 'editor']
  gate = null
  started = []
  conversations = make()
})

afterEach(async () => {
  await conversations.shutdown()
  db.close()
  data.remove()
})

async function newThread(cards: HandoffCardInput[], text = '听一下这段录音，按它写口播') {
  const thread = await conversations.create(PROJECT, {
    provider: 'claude',
    model: 'haiku',
    permissionMode: 'supervised',
    text,
    cards,
  })
  return { thread, session: provider.sessions.at(-1) as FakeSession }
}

describe('发出的素材卡片按现状交给助手（0203）', () => {
  it('发送时按素材 ID 在会话的项目下重新取，用现在的正文，工具名写成这个助手看到的', async () => {
    const { session } = await newThread([card('拖进来那一刻的旧字：要看详情用 get_asset')])
    expect(new Set(asked.map((each) => JSON.stringify(each)))).toEqual(
      new Set([JSON.stringify({ projectId: PROJECT, id: VOICE })]),
    )
    const prompt = session.turns[0]?.text ?? ''
    expect(prompt).not.toContain('旧字')
    expect(prompt).toContain('`mcp__assets__transcribe_asset`')
    expect(prompt).toContain('`mcp__assets__get_asset`')
    expect(prompt).toContain('`mcp__editor__add_asset`')
    expect(prompt).not.toContain('`assets/')
    const shown = conversations.store.threadItems(session.ctx.threadId).find(({ item }) => item.type === 'user')
    expect(shown?.item).toMatchObject({ cards: [{ text: FRESH, source: assetSource(VOICE) }] })
  })

  it('这个会话没有的工具那一行不写', async () => {
    lists.set('editor', { ok: true, tools: new Set() })
    const { session } = await newThread([card('旧')])
    const prompt = session.turns[0]?.text ?? ''
    expect(prompt).toContain('mcp__assets__transcribe_asset')
    expect(prompt).not.toContain('add_asset')
    expect(prompt).not.toContain('定了要用进剪辑工程')
  })

  it('Antigravity 的会话写成 mcp_assets_… ', async () => {
    const agy = Object.assign(new FakeProvider(), {
      id: 'antigravity',
      toolName: (server: string, tool: string) => `mcp_${server}_${tool}`,
    }) as unknown as FakeProvider
    await conversations.shutdown()
    conversations = make(agy)
    await conversations.create(PROJECT, {
      provider: 'antigravity',
      model: 'haiku',
      permissionMode: 'supervised',
      text: '听',
      cards: [card('旧')],
    })
    expect(agy.sessions[0]?.turns[0]?.text).toContain('`mcp_assets_transcribe_asset`')
  })

  it('素材库里已经没有的照样发，卡片上写明不能用', async () => {
    const { session } = await newThread([card('拖进来时的旧字', assetSource(OTHER))])
    const prompt = session.turns[0]?.text ?? ''
    expect(prompt).not.toContain('旧字')
    expect(prompt).toContain(`（${OTHER}）素材库里已经没有了，不能用`)
  })

  it('新建会话时素材插件起不来：不建会话、不发事件、不起标题', async () => {
    fresh.set(VOICE, { ok: false, error: '素材插件没有起来：端口被占', gone: false })
    const opened: string[] = []
    conversations.createObservers.add((thread) => opened.push(thread.id))
    await expect(newThread([card('旧')])).rejects.toBeInstanceOf(CardsBlocked)
    expect(opened).toEqual([])
    expect(conversations.list(PROJECT)).toEqual([])
    expect(provider.sessions).toHaveLength(0)
  })

  it('素材插件起不来、它的工具用不了时不发，写明是哪个插件', async () => {
    lists.set('assets', { ok: false, error: '插件起不来：端口被占' })
    const error = await newThread([card('旧')]).catch((caught: ThreadError) => caught)
    expect(error).toBeInstanceOf(ThreadError)
    expect((error as ThreadError).status).toBe(409)
    expect((error as Error).message).toContain('素材插件工具不可用')
    expect((error as Error).message).toContain('端口被占')
  })

  it('不是素材的卡片照原文发，不去问素材插件，里面的工具名也不改', async () => {
    const { session } = await newThread([{ title: '分镜 3', text: '要看全文用 `editor/get_panels`' }])
    expect(asked).toEqual([])
    expect(session.turns[0]?.text).toContain('要看全文用 `editor/get_panels`')
  })

  it('只拉起卡片来源的插件，卡片里别的插件没在跑时不去拉起', async () => {
    await newThread([card('旧')])
    expect(started).toEqual([['assets']])
  })

  it('核实的时候会话被删了就不发', async () => {
    const { thread, session } = await newThread([], '开始')
    session.ctx.sink.turnEnded({ status: 'completed' })
    let open = () => {}
    gate = new Promise((resolve) => {
      open = resolve
    })
    const sending = conversations.send(thread.id, { text: '听', cards: [card('旧')] })
    await new Promise((resolve) => setTimeout(resolve, 5))
    await conversations.delete(thread.id, { confirmed: true })
    open()
    await expect(sending).rejects.toBeInstanceOf(ThreadError)
    expect(provider.sessions).toHaveLength(1)
  })

  it('没有来源的旧卡片（填回输入框再发）按正文里的素材 ID 核实，补上来源', async () => {
    const { session } = await newThread([
      {
        title: '素材 · 12月14日(1).mp3',
        text: `素材库里的素材「12月14日(1).mp3」\n- 素材 ID：${VOICE}\n要看详情用 get_asset`,
      },
    ])
    expect(asked).toEqual([{ projectId: PROJECT, id: VOICE }])
    expect(session.turns[0]?.text).toContain('`mcp__assets__transcribe_asset`')
    const shown = conversations.store.threadItems(session.ctx.threadId).find(({ item }) => item.type === 'user')
    expect(shown?.item).toMatchObject({ cards: [{ source: assetSource(VOICE) }] })
  })

  it('认不出的旧卡片照原文发，后面写明读不到', async () => {
    const { session } = await newThread([{ title: '旧', text: `- 素材 ID：${OTHER}\n原来的字` }])
    const prompt = session.turns[0]?.text ?? ''
    expect(prompt).toContain('原来的字')
    expect(prompt).toContain('素材库里已经没有这个素材')
  })

  it('插话时一样按现状核实', async () => {
    const { thread, session } = await newThread([], '先说个别的')
    fresh.set(VOICE, { ok: true, title: 't', text: `${FRESH}\n- 新的一行` })
    await conversations.send(thread.id, { text: '再听这个', cards: [card('旧')] }, { steer: true })
    expect(session.steers[0]?.request.text).toContain('- 新的一行')
    expect(session.steers[0]?.request.text).toContain('mcp__assets__transcribe_asset')
  })

  it.each(['unknown', 'delivered'] as const)('自动接回只核实确认送达的插话卡片 %s', async (outcome) => {
    const { thread, session } = await newThread([])
    await conversations.send(thread.id, { text: '再听', cards: [card('旧')] }, { steer: true })
    session.steers[0]?.settle(outcome)
    await until(() =>
      conversations.store
        .threadItems(thread.id)
        .some(({ item }) => item.type === 'user' && item.steer === (outcome === 'delivered' ? 'delivered' : 'dropped')),
    )
    asked = []
    session.ctx.sink.turnEnded({
      status: 'failed',
      error: '{"error":{"message":"Bad Request","type":null,"code":null,"param":null},"status":400}',
    })
    await until(() => session.turns.length === 2)
    expect(asked).toHaveLength(outcome === 'delivered' ? 1 : 0)
    expect(session.turns[1]?.text.includes(VOICE)).toBe(outcome === 'delivered')
  })

  it('会话连插件工具出过错，下一条带素材卡片的消息先重建会话再发', async () => {
    const { thread, session } = await newThread([], '开始')
    session.ctx.sink.turnEnded({ status: 'completed' })
    broken.add(`${thread.id}/assets`)
    await conversations.send(thread.id, { text: '听', cards: [card('旧')] })
    expect(session.closed).toBe(true)
    const rebuilt = provider.sessions.at(-1) as FakeSession
    expect(rebuilt).not.toBe(session)
    expect(rebuilt.turns[0]?.text).toContain('mcp__assets__transcribe_asset')
  })

  it('会话开的时候还没装素材插件，带素材卡片时先按现在的插件重建再发', async () => {
    servers = []
    const { thread, session } = await newThread([], '开始')
    session.ctx.sink.turnEnded({ status: 'completed' })
    servers = ['assets', 'editor']
    await conversations.send(thread.id, { text: '听', cards: [card('旧')] })
    expect(session.closed).toBe(true)
    const rebuilt = provider.sessions.at(-1) as FakeSession
    expect(rebuilt.ctx.mcpServers.map((server) => server.name)).toEqual(['assets', 'editor'])
    expect(rebuilt.turns[0]?.text).toContain('mcp__assets__transcribe_asset')
  })

  it('要重建但这一轮还没完时，插话不发，写明等这一轮结束', async () => {
    servers = []
    const { thread, session } = await newThread([], '开始')
    servers = ['assets', 'editor']
    const error = await conversations
      .send(thread.id, { text: '听', cards: [card('旧')] }, { steer: true })
      .catch((caught: Error) => caught)
    expect(error).toBeInstanceOf(CardsBlocked)
    expect((error as Error).message).toContain('本轮结束后可发送')
    expect(session.closed).toBe(false)
    expect(session.steers).toHaveLength(0)
  })

  it('重试前核实的时候点了停止，就不再重试', async () => {
    const { thread, session } = await newThread([card('旧')])
    let open = () => {}
    gate = new Promise((resolve) => {
      open = resolve
    })
    session.ctx.sink.turnEnded({
      status: 'failed',
      error: '{"error":{"message":"Bad Request","type":null,"code":null,"param":null},"status":400}',
    })
    await new Promise((resolve) => setTimeout(resolve, 20))
    await conversations.stop(thread.id)
    open()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(session.turns).toHaveLength(1)
    expect(conversations.summary(conversations.get(thread.id)).state).not.toBe('running')
  })

  it('自动重试时把这一轮的素材卡片重新核实一遍再接着做', async () => {
    const { session } = await newThread([card('旧')])
    fresh.set(VOICE, { ok: true, title: 't', text: `${FRESH}\n- 重试前刚加进项目` })
    session.ctx.sink.turnEnded({
      status: 'failed',
      error: '{"error":{"message":"Bad Request","type":null,"code":null,"param":null},"status":400}',
    })
    await new Promise((resolve) => setTimeout(resolve, 50))
    const retried = session.turns.at(-1)?.text ?? ''
    expect(session.turns.length).toBe(2)
    expect(retried).toContain('重新核实')
    expect(retried).toContain('重试前刚加进项目')
  })
})

describe('旧消息的卡片重发时按正文里的素材 ID 核实（0203）', () => {
  async function failed(cards: HandoffCardInput[]) {
    const codex = Object.assign(new FakeProvider(), {
      id: 'codex',
      sharesSubscription: () => true,
    }) as unknown as FakeProvider
    await conversations.shutdown()
    conversations = make(codex)
    const thread = await conversations.create(PROJECT, {
      provider: 'codex',
      model: 'haiku',
      permissionMode: 'supervised',
      text: '听',
      cards,
    })
    const session = codex.sessions[0] as FakeSession
    const turnId = session.turns[0]?.turnId as string
    session.ctx.sink.turnEnded({
      status: 'failed',
      error: 'Bad Request',
      failure: {
        kind: 'badRequest',
        reason: 'Bad Request',
        detail: null,
        retryable: false,
        codexInputSession: conversations.get(thread.id).providerSessionId,
      } as never,
    })
    const summary = conversations.summary(conversations.get(thread.id))
    expect(summary.recoveryTurnId).toBe(turnId)
    asked = []
    return { thread, session, turnId }
  }

  it.each([false, true])('核实失败的素材保留历史约束和失败原因，只精简成功的卡片，混合成功 %s', async (mixed) => {
    fresh.set(OTHER, { ok: true, title: '同名', text: '历史约束：只听开头' })
    const { thread, session, turnId } = await failed([
      card('旧', assetSource(OTHER)),
      ...(mixed ? [card('旧'), card('重复')] : []),
    ])
    fresh.set(OTHER, { ok: false, gone: false, error: '存储离线' })
    fresh.set(VOICE, { ok: true, title: '同名', text: '最新状态' })
    await conversations.send(thread.id, '接着做', { recovery: { turnId, intent: 'continue' } })
    const prompt = session.turns.at(-1)?.text ?? ''
    expect(prompt).toContain('历史约束：只听开头')
    expect(prompt).toContain(OTHER)
    expect(prompt).toContain('存储离线')
    expect(prompt).not.toContain('还没加到这个项目')
    expect(prompt.match(/最新状态/g) ?? []).toHaveLength(mixed ? 1 : 0)
    expect(asked.map(({ id }) => id)).toEqual(mixed ? [OTHER, VOICE] : [OTHER])
  })

  it('旧单卡保留历史说明，未送达的插话不进入核实或恢复', async () => {
    const { thread, session, turnId } = await failed([])
    conversations.store.append(thread.id, {
      kind: 'item',
      turnId,
      itemId: 'legacy',
      data: { type: 'user', text: '核对', card: { title: '旧', text: `历史约束 ${VOICE}` } },
    })
    conversations.store.append(thread.id, {
      kind: 'item',
      turnId,
      itemId: 'dropped',
      data: {
        type: 'user',
        text: '不要交给助手',
        steer: 'dropped',
        cards: [{ title: '插话', text: '旧', source: assetSource(OTHER) }],
      },
    })
    await conversations.send(thread.id, '接着做', { recovery: { turnId, intent: 'continue' } })
    const prompt = session.turns.at(-1)?.text ?? ''
    expect(prompt).toContain(`历史约束 ${VOICE}`)
    expect(prompt).not.toContain('不要交给助手')
    expect(asked).toEqual([{ projectId: PROJECT, id: VOICE }])
  })

  it('重新核实期间权限变化，原恢复请求不能沿用新权限发送', async () => {
    const { thread, session, turnId } = await failed([card('旧')])
    let release = () => {}
    gate = new Promise((resolve) => {
      release = resolve
    })
    const pending = conversations.send(thread.id, '接着做', { recovery: { turnId, intent: 'continue' } })
    await until(() => asked.length === 1)
    await conversations.updateSettings(thread.id, { permissionMode: 'full-access' })
    release()
    await expect(pending).rejects.toThrow('会话状态')
    expect(session.turns).toHaveLength(1)
  })

  it('没有来源的旧卡片，codex 重发时把核实过的现状接在恢复的话后面', async () => {
    const { thread, session, turnId } = await failed([
      {
        title: '素材 · 12月14日(1).mp3',
        text: `素材库里的素材「12月14日(1).mp3」\n- 素材 ID：${VOICE}\n要看详情用 get_asset`,
      },
      { title: '镜头', text: '只核对 s1 第三版' },
    ])
    fresh.set(VOICE, { ok: true, title: '录音', text: FRESH.replace('还没加到这个项目', '已在项目中') })
    let release = () => {}
    gate = new Promise((resolve) => {
      release = resolve
    })
    const recovery = { turnId, intent: 'continue' } as const
    const pending = conversations.send(thread.id, '接着做', { recovery })
    await until(() => asked.length === 1)
    const command = { type: 'command', command: 'write', output: '', exitCode: null, status: 'running' } as const
    session.ctx.sink.item('late', command)
    release()
    await expect(pending).rejects.toThrow('结果')
    expect(session.turns).toHaveLength(1)
    session.ctx.sink.item('late', { ...command, status: 'completed', exitCode: 0 })
    asked = []
    await conversations.send(thread.id, '接着做', { recovery })
    expect(asked).toEqual([{ projectId: PROJECT, id: VOICE }])
    const prompt = session.turns.at(-1)?.text ?? ''
    expect(prompt).toContain('重新核实')
    expect(prompt).toContain('mcp__assets__transcribe_asset')
    expect(prompt).toContain('只核对 s1 第三版')
    expect(prompt).toContain('已在项目中')
    expect(prompt).not.toMatch(/还没加到这个项目|assets\/transcribe_asset/)
  })
})

describe('取原件的只读目录交给会话（0203）', () => {
  it('开会话时把这个会话的目录作为额外可读目录交给助手，删会话时清掉', async () => {
    const { thread, session } = await newThread([], '开始')
    expect(session.ctx.readDirs).toEqual([`/cache/assets/threads/${thread.id}`])
    session.ctx.sink.turnEnded({ status: 'completed' })
    await conversations.delete(thread.id, { confirmed: true })
    expect(forgotten).toEqual([thread.id])
  })
})
