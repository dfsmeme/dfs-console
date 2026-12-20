import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { ProjectId } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AGY_DEFAULT_MODEL, type PermissionMode } from '../../shared/api.ts'
import { threadAttention } from '../../shared/thread-attention.ts'
import { openDatabase } from '../db.ts'
import { EventHub } from '../events.ts'
import { tempDir, until, writeText } from '../testing.ts'
import { Conversations } from '../threads/conversations.ts'
import { Titler } from '../titles/titler.ts'
import { AGY_CATALOG_TTL_MS, AGY_LOGIN_HINT, AntigravityProvider } from './antigravity.ts'
import { defaultSessionConfig } from './session-config.ts'

const fixture = fileURLToPath(new URL('../test-fixtures/agents/', import.meta.url))
const mock = readFileSync(join(fixture, 'antigravity-session.cjs'), 'utf8')
const previous = '1aa42d04-ecb2-461f-8b6a-340a479814fb'
const chat = '2aa42d04-ecb2-461f-8b6a-340a479814fb'
const title = '3aa42d04-ecb2-461f-8b6a-340a479814fb'

describe.runIf(process.platform === 'linux')('Antigravity 业务进程', () => {
  let data: ReturnType<typeof tempDir>
  let provider: AntigravityProvider
  let profile: string
  let outcomes: string[]
  let bindings: string[]
  let now: number
  const path = (name: string) => join(data.dir, name)
  const hold = (event: string) => writeText(path(event), '')
  const release = (event: string) => rmSync(path(event))
  const events = () => readFileSync(path('events'), 'utf8').trim().split('\n')
  const seen = (line: string) => until(() => events().includes(line))

  function install(revision: string) {
    writeText(path('next'), `#!${process.execPath}\nprocess.env.REVISION = '${revision}'\n${mock}`)
    chmodSync(path('next'), 0o700)
    renameSync(path('next'), path('agy'))
  }

  beforeEach(() => {
    data = tempDir()
    now = Date.now()
    profile = 'one'
    outcomes = []
    bindings = []
    install('A')
    hold('events')
    writeText(path('id-chat'), chat)
    writeText(path('id-title'), title)
    mkdirSync(path('store'))
    provider = createProvider()
  })

  function createProvider(referenced?: (id: string) => boolean) {
    return new AntigravityProvider({
      referenced,
      config: () =>
        defaultSessionConfig('antigravity', {
          PATH: data.dir,
          HOME: data.dir,
          PROFILE: profile,
          FIXTURE: join(fixture, 'antigravity-turn.json'),
        }),
      now: () => now,
    })
  }

  afterEach(async () => {
    await provider.shutdown()
    const unexpected = events().filter((line) => line.includes(' unexpected '))
    data.remove()
    expect(unexpected).toEqual([])
  })

  function startChat(
    resume: string | null = null,
    model = 'gemini-4-neon',
    effort: string | null = null,
    permissionMode: PermissionMode = 'supervised',
  ) {
    const session = provider.open({
      threadId: 'test',
      cwd: path('chat'),
      providerSessionId: resume,
      resume: Boolean(resume),
      model,
      permissionMode,
      mcpServers: [],
      sink: {
        item: () => {},
        image: () => null,
        providerSession: (id) => bindings.push(id),
        providerModel: (id, actual) => bindings.push(`${id} ${actual}`),
        approval: async () => ({ decision: 'decline', feedback: null }),
        turnEnded: (outcome) => outcomes.push(outcome.status),
      },
    })
    return session.startTurn({
      turnId: 'turn',
      text: 'test',
      model,
      traits: { effort, fast: false, ultracode: false },
      permissionMode,
    })
  }

  function startTitle(timeoutMs = 5000) {
    return provider.oneShot({
      cwd: path('title'),
      model: 'gemini-4-neon',
      effort: null,
      prompt: 'test',
      timeoutMs,
    })
  }

  const count = (event: string) => events().filter((line) => line.slice(2) === event).length
  const retained = (id: string) => readFileSync(path(`store/${id}`), 'utf8')
  function untouched(id: string) {
    for (const event of ['configure', 'prompt', 'close', 'cancel', 'resume']) expect(count(`${event} ${id}`)).toBe(0)
  }

  it.each(['停止', '再次退出'])('长轮次退出后在原会话接着运行，再%s只记一次终态', async (action) => {
    const db = openDatabase(':memory:')
    const chats = new Conversations({
      db,
      hub: new EventHub(),
      providers: [provider],
      projects: { resolve: (id) => ({ id: ProjectId.parse(id), name: 'mock', dir: path('chat') }) },
      retryDelays: [10],
    })
    try {
      const prompt = `prompt ${chat}`
      hold(prompt)
      const { id } = await chats.create('prj_01ARYZ6S41TSV4RRFFQ69G5FAV', {
        provider: 'antigravity',
        model: 'gemini-4-neon',
        permissionMode: 'supervised',
        text: 'test',
      })
      await seen(`A ${prompt}`)
      hold(`crash ${prompt}`)
      await until(() => count(prompt) === 2)
      expect(count(`resume ${chat}`)).toBe(1)
      const summary = () => chats.summary(chats.get(id))
      const stopped = action === '停止'
      if (stopped) {
        const stopping = chats.stop(id, summary().stopTarget)
        await seen(`A cancel ${chat}`)
        release(prompt)
        await stopping
      } else {
        hold(`crash ${prompt}`)
        await until(() => summary().state === 'idle')
      }
      const turns = chats.store.eventsAfter(id, 0).filter((event) => event.kind === 'turn')
      expect(turns[1].data).toMatchObject({
        type: 'retrying',
        error: expect.stringContaining('agy acp'),
        failure: { kind: 'exited' },
      })
      expect(turns.map((event) => event.data.type)).toEqual([
        'started',
        'retrying',
        'retrying',
        stopped ? 'interrupted' : 'failed',
      ])
      expect(turns.at(-1)?.data).toMatchObject(
        stopped ? { type: 'interrupted', reason: null } : { type: 'failed', retries: 1, failure: { kind: 'exited' } },
      )
      expect(summary().lastTurn?.outcome).toBe(stopped ? 'stopped' : 'failed')
      expect(threadAttention(summary(), Date.now() + 5000)).toBe(stopped ? null : 'failed')
    } finally {
      await chats.shutdown()
      db.close()
    }
  })

  it('未发消息，首次、重启、换版、换配置、清单过期、重查和标题预选都不启动 ACP', async () => {
    hold('auth chat')
    const pending = { loggedIn: null, account: null, models: [], defaultModel: null, problem: null }
    expect(await provider.status()).toMatchObject({ ...pending, version: '1.5.25' })
    await provider.shutdown()
    provider = createProvider()
    expect(await provider.status()).toMatchObject(pending)
    now += AGY_CATALOG_TTL_MS
    expect(await provider.status()).toMatchObject(pending)
    install('B')
    expect(await provider.status()).toMatchObject({ ...pending, version: '1.5.32' })
    profile = 'two'
    expect(await provider.status({ refresh: true })).toMatchObject(pending)
    expect(await generateTitle()).toBeNull()
    expect(events().every((line) => line.endsWith(' version'))).toBe(true)
  })

  it('首次按 agy 默认只建业务会话，不写模型，清单到期后不借标题重开，重启后用原编号', async () => {
    await provider.status()
    await startChat(null, AGY_DEFAULT_MODEL)
    await until(() => outcomes.length)
    expect(count(`configure ${chat}`)).toBe(0)
    expect((await provider.status()).models).toHaveLength(8)
    now += AGY_CATALOG_TTL_MS
    expect(await generateTitle()).toBeNull()
    expect((await provider.status()).models).toHaveLength(0)
    await provider.shutdown()
    provider = createProvider()
    await provider.status()
    await startChat(chat)
    await until(() => outcomes.length === 2)
    expect(count('new chat')).toBe(1)
    expect(count('new title')).toBe(0)
    expect(count(`resume ${chat}`)).toBe(1)
    expect(count(`prompt ${chat}`)).toBe(2)
    expect(await provider.status()).toMatchObject({ loggedIn: true, defaultModel: null })
  })

  it.each(['reply', 'notice'])(
    '默认模型先绑定编号，权限设置完成后才记录实际发送的模型，不覆盖初始默认 %s',
    async (source) => {
      if (source === 'notice') hold('mode notice')
      const gate = `set ${chat} mode auto`
      hold(gate)
      hold('mode changes model')
      const opening = startChat(null, AGY_DEFAULT_MODEL, null, 'auto')
      await seen(`A ${gate}`)
      expect(bindings).toEqual([chat])
      release(gate)
      await opening
      await seen(`A actual ${chat} gemini-4-carbon high`)
      expect(bindings).toEqual([chat, `${chat} gemini-4-carbon`])
      expect((await provider.status()).defaultModel).toBe('gemini-4-neon')
    },
  )

  it('默认模型最终配置自相矛盾时仅绑定原号，不发提示也不记旧值', async () => {
    hold('mode changes model')
    hold('mode conflict')
    await expect(startChat(null, AGY_DEFAULT_MODEL, null, 'auto')).rejects.toThrow(/模型/)
    expect(bindings).toEqual([chat])
    expect(count(`prompt ${chat}`)).toBe(0)
  })

  it('默认模型没有型号信息仍可发送，不猜测型号', async () => {
    hold('no options')
    hold('no models')
    await startChat(null, AGY_DEFAULT_MODEL)
    await seen(`A prompt ${chat}`)
    expect(bindings).toEqual([chat])
  })

  it('确认未登录后仅提示，重查回到未知状态，实际登录后对话和标题均可用', async () => {
    hold('auth chat')
    await provider.status()
    await expect(startChat()).rejects.toThrow(AGY_LOGIN_HINT())
    expect(await provider.status()).toMatchObject({ loggedIn: false, problem: AGY_LOGIN_HINT() })
    expect(await generateTitle()).toBeNull()
    release('auth chat')
    expect((await provider.status({ refresh: true })).loggedIn).toBeNull()
    await startChat()
    await until(() => outcomes.length)
    expect(await generateTitle()).toMatchObject({ title: '模型清单' })
    await seen(`A close ${title}`)
    expect(count('new title')).toBe(1)
  })

  it.each([
    ['no options', 'gemini-4-neon', null],
    ['unchanged', 'gemini-4-carbon', null],
    ['unchanged', 'gemini-4-neon', 'low'],
    ['', 'unknown', null],
    ['', 'gemini-4-neon', 'unsupported'],
  ] as const)('已选模型或强度不能确认就停下 %s %s %s', async (flag, model, effort) => {
    if (flag) hold(flag)
    await provider.status()
    await expect(startChat(null, model, effort)).rejects.toThrow(/模型|强度/)
    expect(count('new chat')).toBe(1)
    expect(count(`prompt ${chat}`)).toBe(0)
    expect(await provider.status()).toMatchObject({ loggedIn: true })
  })

  const hydrogen = () =>
    provider.oneShot({ cwd: path('title'), model: 'gemini-4-hydrogen', effort: 'low', prompt: 'test', timeoutMs: 5000 })

  it.each(['model', 'thought_level'])('同一回包重复 %s 且同值，默认模型可以确认', async (key) => {
    hold(`duplicate ${key}`)
    hold('same value')
    await startChat(null, AGY_DEFAULT_MODEL)
    await seen(`A actual ${chat} gemini-4-neon high`)
    expect(bindings).toEqual([chat, `${chat} gemini-4-neon`])
    expect((await provider.status()).models[0]?.defaultEffort).toBe('high')
  })

  it.each([
    ['model', false],
    ['model', true],
    ['thought_level', false],
    ['thought_level', true],
  ] as const)('同一回包重复 %s 且互斥时不选首项、不尝试改写，反序 %s', async (key, reverse) => {
    hold(`duplicate ${key}`)
    if (reverse) hold('reverse')
    else hold('no models')
    await expect(startChat(null, 'gemini-4-neon', 'high')).rejects.toThrow('不一致')
    expect(bindings).toEqual([chat])
    expect(count(`configure ${chat}`)).toBe(0)
    expect(count(`prompt ${chat}`)).toBe(0)
    await provider.shutdown()
    provider = createProvider()
    await expect(startChat(chat, 'gemini-4-neon', 'high')).rejects.toThrow('不一致')
    expect(count(`prompt ${chat}`)).toBe(0)
    release(`duplicate ${key}`)
    await provider.shutdown()
    provider = createProvider()
    await startChat(chat, 'gemini-4-neon', 'high')
    await seen(`A actual ${chat} gemini-4-neon high`)
    expect(count('new chat')).toBe(1)
    expect(count(`resume ${chat}`)).toBe(2)
  })

  it('权限和标题设置回执中强度互斥，保留默认标记和编号，两个会话都不发', async () => {
    hold('duplicate after mode')
    hold('duplicate after thought_level')
    await expect(startChat(null, AGY_DEFAULT_MODEL, null, 'auto')).rejects.toThrow('不一致')
    expect(bindings).toEqual([chat])
    await expect(hydrogen()).rejects.toThrow('不一致')
    await seen(`A close ${title}`)
    expect(count(`prompt ${chat}`)).toBe(0)
    expect(count(`prompt ${title}`)).toBe(0)
  })

  it.each([null, chat])('新建或恢复回执后同批更新模型，不用旧配置发提示 %s', async (resume) => {
    hold(`after open ${chat}`)
    await expect(startChat(resume, 'gemini-4-neon', 'high')).rejects.toThrow('gemini-4-neon')
    expect(count(`prompt ${chat}`)).toBe(0)
  })

  it.each(['chat', 'title'])('设置强度回执后同批升档，%s 不发送', async (kind) => {
    const id = kind === 'chat' ? chat : title
    hold(`after ${id}`)
    await expect(kind === 'chat' ? startChat(null, 'gemini-4-carbon', 'low') : hydrogen()).rejects.toThrow('low')
    expect(count(`prompt ${id}`)).toBe(0)
    if (kind === 'title') await seen(`A close ${title}`)
  })

  it('同批通知先到、确认后到，普通和标题使用各自最后确认的配置', async () => {
    hold(`before ${chat}`)
    hold(`before ${title}`)
    await Promise.all([startChat(null, 'gemini-4-carbon', 'low'), hydrogen()])
    await seen(`A actual ${chat} gemini-4-carbon low`)
    expect(count(`actual ${title} gemini-4-hydrogen low`)).toBe(1)
  })

  it('等待异号新建时标题另收到升档通知，放行后仍须核实', async () => {
    const gate = `set ${title} thought_level low`
    hold(gate)
    hold(`later ${title}`)
    const result = hydrogen().then(
      () => null,
      (error: Error) => error.message,
    )
    await seen(`A ${gate}`)
    hold('new chat')
    const other = startChat()
    await seen('A new chat')
    release(gate)
    await seen(`A changed ${title}`)
    await delay(220)
    expect(count(`prompt ${title}`)).toBe(0)
    await provider.status({ refresh: true })
    release('new chat')
    await other
    await seen(`A actual ${chat} gemini-4-neon high`)
    expect(await result).toContain('low')
    expect(count(`prompt ${title}`)).toBe(0)
    await seen(`A close ${title}`)
  })

  it('认证拒绝带未知数据时保留未决，登录后普通会话和清单可用但不另起标题', async () => {
    hold('auth chat')
    hold('auth data')
    await expect(startChat()).rejects.toThrow(AGY_LOGIN_HINT())
    release('auth chat')
    await provider.status({ refresh: true })
    await startChat()
    await seen(`A actual ${chat} gemini-4-neon high`)
    expect((await provider.status()).models).toHaveLength(8)
    await expect(hydrogen()).rejects.toThrow('冲突')
    expect(count('new title')).toBe(0)
  })

  it.each(['batch', 'split'])('并行重查不打断正在回复的普通对话和标题 %s', async (mode) => {
    await provider.status()
    hold(`${mode} title`)
    hold(`${mode} chat`)
    hold(`prompt ${chat}`)
    hold(`prompt ${title}`)
    await startChat()
    await seen(`A prompt ${chat}`)
    const result = generateTitle()
    await seen(`A prompt ${title}`)
    expect((await provider.status({ refresh: true })).loggedIn).toBeNull()
    expect(count('new chat')).toBe(1)
    expect(count('new title')).toBe(1)
    release(`prompt ${chat}`)
    release(`prompt ${title}`)
    expect(await result).toMatchObject({ title: '模型清单' })
    await until(() => outcomes.length)
    expect(outcomes).toEqual(['completed'])
    await seen(`A close ${title}`)
    expect(count(`close ${chat}`)).toBe(0)
  })

  it('已知清单的标题明确遇到未登录时撤下旧状态，不再尝试其他标题', async () => {
    await startChat()
    await until(() => outcomes.length)
    hold('auth title')
    expect(await generateTitle()).toBeNull()
    expect(await provider.status()).toMatchObject({ loggedIn: false, models: [], problem: AGY_LOGIN_HINT() })
    release('auth title')
    expect(await generateTitle()).toBeNull()
    expect(count('new title')).toBe(0)
  })

  it.each(['B', 'C'])('已获清单后程序原位替换 %s，即使版本号相同也不复用，旧会话仍能完成', async (revision) => {
    hold(`prompt ${chat}`)
    await startChat()
    await seen(`A prompt ${chat}`)
    expect((await provider.status()).models).toHaveLength(8)
    install(revision)
    expect(await provider.status()).toMatchObject({
      version: revision === 'B' ? '1.5.32' : '1.5.25',
      models: [],
      loggedIn: null,
    })
    expect(await generateTitle()).toBeNull()
    expect(count('new chat')).toBe(1)
    expect(count('new title')).toBe(0)
    release(`prompt ${chat}`)
    await until(() => outcomes.length)
    expect(outcomes).toEqual(['completed'])
  })

  it.each(['missing', 'exit'])('普通新建 %s 没有拿到编号，刷新不发额外请求或标题', async (failure) => {
    hold(`${failure} chat`)
    await expect(startChat()).rejects.toThrow()
    expect(await provider.status({ refresh: true })).toMatchObject({ models: [], loggedIn: null })
    expect(await generateTitle()).toBeNull()
    expect(count('new title')).toBe(0)
    untouched(chat)
  })

  it('重查期间迟到的会话不会回填旧清单，等待异号新建超过三秒不打断标题', async () => {
    await provider.status()
    hold('new chat')
    const started = startChat()
    await seen('A new chat')
    const result = startTitle()
    await seen('A reply title')
    await provider.status({ refresh: true })
    await delay(3250)
    release('new chat')
    await started
    expect(await result).toContain('模型清单')
    expect((await provider.status()).models).toEqual([])
  }, 10000)

  it('普通对话记录和已知标题编号不可被重复认领', async () => {
    provider = createProvider((id) => id === chat)
    await expect(startChat()).rejects.toThrow('冲突')
    untouched(chat)
    await startTitle()
    writeText(path('id-chat'), title)
    await expect(startChat()).rejects.toThrow('冲突')
    expect(count(`prompt ${title}`)).toBe(1)
  })
  it('同批活动先于新建回复时，普通对话和标题都拒绝认领，不发提示词', async () => {
    hold('early chat')
    hold('early title')
    await expect(startChat()).rejects.toThrow('冲突')
    await expect(startTitle()).rejects.toThrow('冲突')
    expect(events().some((line) => line.includes(' prompt '))).toBe(false)
  })

  it('切换环境时保留正在握手的旧轮次', async () => {
    hold('init one')
    const chatStarted = startChat()
    await seen('A init one')
    profile = 'two'
    provider.invalidate()
    expect((await provider.status()).loggedIn).toBeNull()
    release('init one')
    await chatStarted
    await until(() => outcomes.length)
    expect(outcomes).toEqual(['completed'])
  })

  function generateTitle() {
    const titler = new Titler({
      enabled: () => true,
      workDir: path('title'),
      log: () => {},
      backends: {
        status: () => provider.status(),
        agy: (request) => provider.oneShot(request),
        codex: async () => '',
      },
    })
    return titler.generate(
      { id: 'test', provider: 'antigravity', projectId: 'video', parentId: null, titleSource: 'rule', language: 'zh' },
      { language: 'zh', project: 'video', message: 'test', cards: [] },
    )
  }

  it('标题先收到未决普通对话的编号，不设置模型、不发消息、不关闭', async () => {
    writeText(path('id-title'), chat)
    hold('new chat')
    const started = expect(startChat()).rejects.toThrow('冲突')
    await seen('A new chat')
    await provider.status({ refresh: true })
    const generating = expect(startTitle()).rejects.toThrow('冲突')
    await seen('A reply title')
    release('new chat')
    await Promise.all([started, generating])
    await provider.shutdown()
    untouched(chat)
    expect(retained(chat)).toBe('chat')
  })

  it('等待并发新建超过标题本身的期限，迟到的同号回复不能触发提示或关闭', async () => {
    writeText(path('id-title'), chat)
    hold('new chat')
    const started = expect(startChat()).rejects.toThrow('冲突')
    await seen('A new chat')
    await expect(startTitle(150)).rejects.toThrow('冲突')
    untouched(chat)
    release('new chat')
    await started
    await provider.shutdown()
    untouched(chat)
  })

  it('普通新建拒绝后同号标题不发消息，已绑定的原对话仍能正常恢复', async () => {
    hold('reject chat')
    await expect(startChat()).rejects.toThrow()
    writeText(path('id-title'), chat)
    await expect(startTitle()).rejects.toThrow('冲突')
    untouched(chat)
    await startChat(previous)
    await until(() => outcomes.length)
    expect(count(`resume ${previous}`)).toBe(1)
    expect(outcomes).toEqual(['completed'])
  })

  it('普通新建已经超时，标题在原连接结束前拿到相同编号也不能使用', async () => {
    writeText(path('id-title'), chat)
    hold('new chat')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const failure = expect(startChat()).rejects.toThrow('session/new')
      await vi.waitFor(() => expect(events()).toContain('A new chat'), { timeout: 5000 })
      await vi.advanceTimersByTimeAsync(30_001)
      await failure
      expect((await provider.status({ refresh: true })).models).toHaveLength(0)
      const generating = expect(startTitle()).rejects.toThrow('冲突')
      await vi.waitFor(() => expect(events()).toContain('A reply title'), { timeout: 5000 })
      untouched(chat)
      await vi.advanceTimersByTimeAsync(3501)
      await generating
    } finally {
      vi.useRealTimers()
    }
    await provider.shutdown()
    untouched(chat)
    expect(retained(chat)).toBe('chat')
  }, 15000)

  it('退出限时回收拒退的 ACP 进程，独立进程不受影响', async () => {
    const sentinel = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore' })
    hold('stubborn chat')
    try {
      await startChat()
      const line = await until(() => events().find((line) => line.startsWith('A stubborn ')))
      const pid = line.split(' ')[2]
      expect(existsSync(`/proc/${pid}`)).toBe(true)
      await provider.shutdown()
      expect(events()).toContain('A acp-term')
      await until(() => !existsSync(`/proc/${pid}`))
      expect(sentinel.exitCode).toBeNull()
      expect(sentinel.signalCode).toBeNull()
      expect(retained(chat)).toBe('chat')
    } finally {
      if (sentinel.exitCode === null && sentinel.signalCode === null) {
        const exit = once(sentinel, 'exit')
        sentinel.kill()
        await exit
      }
    }
  }, 15000)
})
