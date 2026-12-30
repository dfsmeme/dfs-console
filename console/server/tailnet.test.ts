import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDataDir } from './db.ts'
import {
  ADDRESS_WATCH_MS,
  FIRST_CHECK_MS,
  refuseTailscale,
  type ServeMark,
  type ServeMarkStore,
  SLOWEST_CHECK_MS,
  serveMarkStore,
  Tailnet,
  type TailnetState,
  watchAddresses,
} from './tailnet.ts'
import { type CommandResult, TailscaleCommandError, type TailscaleRunner } from './tailscale.ts'
import { tempDir, until } from './testing.ts'

function fixture(name: string) {
  return readFileSync(new URL(`./test-fixtures/tailscale/${name}.json`, import.meta.url), 'utf8')
}

const ok = (stdout: string): CommandResult => ({ code: 0, stdout, stderr: '' })

function fakeTailscale(
  start: { status?: string; serve?: string; missing?: boolean; offFails?: boolean; hold?: Promise<void> } = {},
) {
  const state = {
    status: fixture(start.status ?? 'status-running'),
    serve: start.serve ? fixture(start.serve) : 'null',
    missing: start.missing ?? false,
    serveDenied: false,
    offFails: start.offFails ?? false,
  }
  const calls: string[] = []
  const run: TailscaleRunner = async (args) => {
    calls.push(args.join(' '))
    await new Promise((resolve) => setTimeout(resolve, 5))
    if (state.missing) throw new TailscaleCommandError('missing', 'spawn tailscale ENOENT')
    if (args[0] === 'status') return ok(state.status)
    if (args[0] === 'serve' && args[1] === 'status') return ok(state.serve)
    if (args[0] === 'serve' && args.at(-1) === 'off') {
      if (state.offFails) return { code: 1, stdout: '', stderr: 'boom' }
      state.serve = 'null'
      return ok('')
    }
    if (args[0] === 'serve') {
      await start.hold
      if (state.serveDenied) return { code: 1, stdout: '', stderr: 'Access denied: serve config denied' }
      state.serve = fixture('serve-ours')
      return ok('')
    }
    throw new Error(`没准备 ${args.join(' ')}`)
  }
  return { run, calls, state }
}

function memoryMarks(initial: ServeMark | null = null) {
  let mark = initial
  const store: ServeMarkStore = {
    read: () => mark,
    write: (next) => {
      mark = next
    },
  }
  return store
}

function track(tailnet: Tailnet) {
  const states: TailnetState['kind'][] = []
  tailnet.onChange((state) => states.push(state.kind))
  return states
}

const SERVE = 'serve --bg --https=443 http://127.0.0.1:9010'
const UNSERVE = 'serve --https=443 --set-path=/ off'

describe('打开远程访问', () => {
  it('443 空着时配上 serve，得到地址', async () => {
    const fake = fakeTailscale()
    const tailnet = new Tailnet({ run: fake.run, localPort: 9010 })
    const states = track(tailnet)
    await tailnet.apply(true)
    expect(fake.calls).toEqual([
      'status --json',
      'serve status --json',
      'status --json',
      'serve status --json',
      SERVE,
      'status --json',
      'serve status --json',
    ])
    expect(states).toEqual(['busy', 'on'])
    expect(tailnet.state).toEqual({ kind: 'on', url: 'https://studio.example-tailnet.ts.net/' })
  })

  it('已经指向工作台就不再执行', async () => {
    const fake = fakeTailscale({ serve: 'serve-ours' })
    const tailnet = new Tailnet({ run: fake.run, localPort: 9010 })
    await tailnet.apply(true)
    expect(fake.calls).not.toContain(SERVE)
    expect(tailnet.state).toEqual({ kind: 'on', url: 'https://studio.example-tailnet.ts.net/' })
  })

  it('出问题时写明原因，再打开一次就重试', async () => {
    const fake = fakeTailscale({ status: 'status-needs-login' })
    const tailnet = new Tailnet({ run: fake.run, localPort: 9010 })
    await tailnet.apply(true)
    const state = tailnet.state
    expect(state.kind).toBe('problem')
    const message = state.kind === 'problem' ? state.message : ''
    expect(message).toContain('tailscale up')
    expect(message).toContain('在“地址和设备”中重试')
    fake.state.status = fixture('status-running')
    await tailnet.apply(true)
    expect(tailnet.state.kind).toBe('on')
  })

  it('配置期间的状态', async () => {
    const tailnet = new Tailnet({ run: fakeTailscale().run, localPort: 9010 })
    const states: TailnetState[] = []
    tailnet.onChange((state) => states.push(state))
    await tailnet.apply(true)
    await tailnet.apply(false)
    expect(states).toEqual([
      { kind: 'busy', enabling: true },
      { kind: 'on', url: 'https://studio.example-tailnet.ts.net/' },
      { kind: 'busy', enabling: false },
      { kind: 'off' },
    ])
  })
})

describe('关掉远程访问', () => {
  it('443 指向工作台时撤掉', async () => {
    const fake = fakeTailscale()
    const tailnet = new Tailnet({ run: fake.run, localPort: 9010 })
    await tailnet.apply(true)
    fake.calls.length = 0
    await tailnet.apply(false)
    expect(fake.calls).toEqual([
      'status --json',
      'serve status --json',
      'serve status --json',
      UNSERVE,
      'serve status --json',
    ])
    expect(tailnet.state.kind).toBe('off')
  })

  it('443 指向别的服务时不动', async () => {
    const fake = fakeTailscale({ serve: 'serve-other' })
    const tailnet = new Tailnet({ run: fake.run, localPort: 9010 })
    await tailnet.apply(true)
    expect(tailnet.state.kind).toBe('problem')
    await tailnet.apply(false)
    expect(fake.calls).not.toContain(UNSERVE)
    expect(tailnet.state.kind).toBe('off')
  })

  it('没装 tailscale 时关掉就是关着', async () => {
    const fake = fakeTailscale({ missing: true })
    const tailnet = new Tailnet({ run: fake.run, localPort: 9010 })
    await tailnet.apply(true)
    expect(tailnet.state.kind).toBe('problem')
    await tailnet.apply(false)
    expect(tailnet.state.kind).toBe('off')
  })

  it('撤不掉时只给查看状态的命令', async () => {
    const fake = fakeTailscale({ serve: 'serve-ours', offFails: true })
    const tailnet = new Tailnet({ run: fake.run, localPort: 9010 })
    await tailnet.apply(true)
    await tailnet.apply(false)
    expect(tailnet.state).toMatchObject({
      kind: 'problem',
      message: expect.stringMatching(/远程访问已关闭.*尚未确认 443 端口转发已撤销.*tailscale serve status/),
    })
  })

  it('一开始就是关的不碰 tailscale', async () => {
    const fake = fakeTailscale()
    const tailnet = new Tailnet({ run: fake.run, localPort: 9010 })
    await tailnet.apply(false)
    expect(fake.calls).toEqual([])
  })
})

describe('连着切换', () => {
  it('还没动手就改回去了，什么都不执行', async () => {
    const fake = fakeTailscale()
    const tailnet = new Tailnet({ run: fake.run, localPort: 9010 })
    void tailnet.apply(true)
    await tailnet.apply(false)
    expect(fake.calls).toEqual([])
    expect(tailnet.state.kind).toBe('off')
  })

  it('正在配置时又关掉，配完接着撤掉', async () => {
    let release = () => {}
    const fake = fakeTailscale({ hold: new Promise((resolve) => (release = resolve)) })
    const tailnet = new Tailnet({ run: fake.run, localPort: 9010 })
    const first = tailnet.apply(true)
    await until(() => fake.calls.includes(SERVE))
    const second = tailnet.apply(false)
    expect(second).toBe(first)
    release()
    await second
    expect(fake.calls.filter((call) => call === SERVE || call === UNSERVE)).toEqual([SERVE, UNSERVE])
    expect(tailnet.state.kind).toBe('off')
    expect(fake.state.serve).toBe('null')
  })

  it('开了又开只配一次', async () => {
    const fake = fakeTailscale()
    const tailnet = new Tailnet({ run: fake.run, localPort: 9010 })
    void tailnet.apply(true)
    await tailnet.apply(true)
    await tailnet.apply(true)
    expect(fake.calls.filter((call) => call === SERVE)).toHaveLength(1)
  })
})

describe('开着时自己复查', () => {
  const URL_ON = { kind: 'on', url: 'https://studio.example-tailnet.ts.net/' }
  const SETTLE_MS = 100

  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  async function started(start: Parameters<typeof fakeTailscale>[0] = {}) {
    const fake = fakeTailscale(start)
    const tailnet = new Tailnet({ run: fake.run, localPort: 9010 })
    const applied = tailnet.apply(true)
    await vi.advanceTimersByTimeAsync(SETTLE_MS)
    await applied
    const states = track(tailnet)
    return { fake, tailnet, states }
  }
  const message = (tailnet: Tailnet) => (tailnet.state.kind === 'problem' ? tailnet.state.message : '')

  it.each([
    ['没登录', { status: 'status-needs-login' }],
    ['停着', { status: 'status-stopped' }],
    ['没装', { missing: true }],
    ['没有 MagicDNS', { status: 'status-no-magicdns' }],
    ['没开 HTTPS', { status: 'status-no-https' }],
  ])('启动时%s，就绪后不用重启就配好、通知一次', async (_, start) => {
    const { fake, tailnet, states } = await started(start)
    expect(tailnet.state.kind).toBe('problem')
    fake.state.status = fixture('status-running')
    fake.state.missing = false
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_MS + SETTLE_MS)
    expect(tailnet.state).toEqual(URL_ON)
    expect(states).toEqual(['on'])
    expect(fake.calls.filter((call) => call === SERVE)).toHaveLength(1)
  })

  it('中途断开写明原因，恢复后回到原来的地址，不重配转发', async () => {
    const { fake, tailnet, states } = await started({ serve: 'serve-ours' })
    fake.state.status = fixture('status-stopped')
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_MS + SETTLE_MS)
    expect(message(tailnet)).toContain('未登录或未运行')
    fake.state.status = fixture('status-running')
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_MS + SETTLE_MS)
    expect(tailnet.state).toEqual(URL_ON)
    expect(states).toEqual(['problem', 'on'])
    expect(fake.calls).not.toContain(SERVE)
  })

  it('一直没就绪时越查越慢，最慢 5 分钟一次，状态没变不通知', async () => {
    const { fake, states } = await started({ missing: true })
    const at: number[] = []
    let seen = fake.calls.length
    for (let second = 1; second <= 3600; second++) {
      await vi.advanceTimersByTimeAsync(1000)
      if (fake.calls.length > seen) at.push(second)
      seen = fake.calls.length
    }
    expect(at.slice(0, 4)).toEqual([5, 15, 35, 75])
    expect(at.length).toBeLessThanOrEqual(18)
    expect((at.at(-1) ?? 0) - (at.at(-2) ?? 0)).toBeGreaterThanOrEqual(SLOWEST_CHECK_MS / 1000)
    expect(states).toEqual([])
  })

  it('催一次马上查，催得密也不超过 5 秒一次，之后重新从快到慢', async () => {
    const { fake, tailnet } = await started({ status: 'status-stopped' })
    await vi.advanceTimersByTimeAsync(SLOWEST_CHECK_MS * 4)
    fake.calls.length = 0
    tailnet.check()
    await vi.advanceTimersByTimeAsync(SETTLE_MS)
    expect(fake.calls).toHaveLength(1)
    for (let i = 0; i < 20; i++) {
      tailnet.check()
      await vi.advanceTimersByTimeAsync(50)
    }
    expect(fake.calls).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_MS)
    expect(fake.calls).toHaveLength(2)
  })

  it('用着时别人撤掉或占了转发，只写明，不抢回来', async () => {
    const { fake, tailnet } = await started({ serve: 'serve-ours' })
    fake.state.serve = 'null'
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_MS + SETTLE_MS)
    expect(message(tailnet)).toContain('尚未发布到 tailnet')
    fake.state.serve = fixture('serve-other')
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_MS + SETTLE_MS)
    expect(message(tailnet)).toContain('http://127.0.0.1:3000')
    fake.state.serve = 'null'
    await vi.advanceTimersByTimeAsync(SLOWEST_CHECK_MS)
    expect(message(tailnet)).toContain('尚未发布到 tailnet')
    expect(fake.calls).not.toContain(SERVE)
  })

  it('没有权限配 serve 的，给了权限后自己配好', async () => {
    const fake = fakeTailscale()
    fake.state.serveDenied = true
    const tailnet = new Tailnet({ run: fake.run, localPort: 9010, platform: 'linux' })
    void tailnet.apply(true)
    await vi.advanceTimersByTimeAsync(SETTLE_MS)
    expect(message(tailnet)).toContain('--operator=$USER')
    fake.state.serveDenied = false
    await vi.advanceTimersByTimeAsync(FIRST_CHECK_MS + SETTLE_MS)
    expect(tailnet.state).toEqual(URL_ON)
  })

  it.each([
    ['配好过', {}],
    ['没装、也没发布过', { missing: true }],
  ])('%s的关掉后停下，不再查', async (_, start) => {
    const { fake, tailnet } = await started(start)
    void tailnet.apply(false)
    await vi.advanceTimersByTimeAsync(SETTLE_MS)
    fake.calls.length = 0
    tailnet.check()
    await vi.advanceTimersByTimeAsync(SLOWEST_CHECK_MS * 2)
    expect(fake.calls).toEqual([])
    expect(tailnet.state.kind).toBe('off')
  })

  it('复查途中关掉，以关掉为准', async () => {
    const { fake, tailnet } = await started({ serve: 'serve-ours' })
    fake.calls.length = 0
    while (fake.calls.length === 0) await vi.advanceTimersByTimeAsync(1)
    const off = tailnet.apply(false)
    await vi.advanceTimersByTimeAsync(SETTLE_MS)
    await off
    expect(fake.calls.slice(-2)).toEqual([UNSERVE, 'serve status --json'])
    expect(tailnet.state.kind).toBe('off')
  })

  it('内网和 Tailscale 地址变化都通知，只有 Tailscale 地址变了才要求复查', async () => {
    let addresses = { lan: [] as string[], tailnet: [] as string[] }
    const changed = vi.fn()
    const stop = watchAddresses(() => addresses, changed)
    await vi.advanceTimersByTimeAsync(ADDRESS_WATCH_MS * 3)
    expect(changed).not.toHaveBeenCalled()
    addresses = { ...addresses, lan: ['http://192.168.1.2:9010'] }
    await vi.advanceTimersByTimeAsync(ADDRESS_WATCH_MS)
    expect(changed).toHaveBeenLastCalledWith(false)
    addresses = { ...addresses, tailnet: ['http://100.64.0.5:9010'] }
    await vi.advanceTimersByTimeAsync(ADDRESS_WATCH_MS * 3)
    expect(changed).toHaveBeenLastCalledWith(true)
    addresses = { lan: [], tailnet: [] }
    await vi.advanceTimersByTimeAsync(ADDRESS_WATCH_MS)
    expect(changed).toHaveBeenCalledTimes(3)
    expect(changed).toHaveBeenLastCalledWith(true)
    stop()
  })
})

describe('断开时关掉远程访问', () => {
  const SETTLE_MS = 100

  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const message = (tailnet: Tailnet) => (tailnet.state.kind === 'problem' ? tailnet.state.message : '')
  const settle = (ms = SETTLE_MS) => vi.advanceTimersByTimeAsync(ms)
  const reconnect = () => settle(FIRST_CHECK_MS + SETTLE_MS)

  async function offWhileDown(down: (state: ReturnType<typeof fakeTailscale>['state']) => void) {
    const fake = fakeTailscale({ serve: 'serve-ours' })
    const marks = memoryMarks()
    const tailnet = new Tailnet({ run: fake.run, localPort: 9010, marks })
    void tailnet.apply(true)
    await settle()
    expect(marks.read()).toBe('published')
    down(fake.state)
    void tailnet.apply(false)
    await settle()
    fake.calls.length = 0
    return { fake, marks, tailnet }
  }
  const stopped = (state: { status: string }) => {
    state.status = fixture('status-stopped')
  }

  it('写明还没撤掉，恢复后自动撤掉，撤完不再查', async () => {
    const { fake, marks, tailnet } = await offWhileDown(stopped)
    expect(message(tailnet)).toContain('远程访问已关闭')
    expect(message(tailnet)).toContain('恢复后将自动撤销转发')
    fake.state.status = fixture('status-running')
    await reconnect()
    expect(fake.state.serve).toBe('null')
    expect(tailnet.state).toEqual({ kind: 'off' })
    expect(marks.read()).toBeNull()
    fake.calls.length = 0
    await settle(SLOWEST_CHECK_MS * 2)
    expect(fake.calls).toEqual([])
  })

  it('期间重启过，启动时没恢复也写明，恢复后照样撤掉', async () => {
    const { fake, marks } = await offWhileDown(stopped)
    const restarted = new Tailnet({ run: fake.run, localPort: 9010, marks: memoryMarks(marks.read()) })
    void restarted.apply(false)
    await settle()
    expect(message(restarted)).toContain('恢复后将自动撤销转发')
    fake.state.status = fixture('status-running')
    await reconnect()
    expect(fake.state.serve).toBe('null')
    expect(restarted.state).toEqual({ kind: 'off' })
  })

  it('期间又打开，以打开为准，不撤', async () => {
    const { fake, marks, tailnet } = await offWhileDown(stopped)
    void tailnet.apply(true)
    await settle()
    expect(marks.read()).toBe('published')
    fake.state.status = fixture('status-running')
    await reconnect()
    expect(tailnet.state.kind).toBe('on')
    expect(fake.calls).not.toContain(UNSERVE)
  })

  it('又打开后重启，也不撤', async () => {
    const { fake, marks, tailnet } = await offWhileDown(stopped)
    void tailnet.apply(true)
    await settle()
    const restarted = new Tailnet({ run: fake.run, localPort: 9010, marks: memoryMarks(marks.read()) })
    fake.state.status = fixture('status-running')
    void restarted.apply(true)
    await settle()
    expect(restarted.state.kind).toBe('on')
    expect(fake.calls).not.toContain(UNSERVE)
  })

  it('正在撤的时候又打开，撤完重新配上', async () => {
    const { fake, tailnet } = await offWhileDown(stopped)
    fake.state.status = fixture('status-running')
    while (!fake.calls.includes(UNSERVE)) await settle(1)
    void tailnet.apply(true)
    await settle()
    expect(tailnet.state.kind).toBe('on')
    expect(fake.state.serve).toBe(fixture('serve-ours'))
  })

  it('恢复后 443 已经指向别的服务，不动，算撤完了', async () => {
    const { fake, tailnet } = await offWhileDown(stopped)
    fake.state.serve = fixture('serve-other')
    fake.state.status = fixture('status-running')
    await reconnect()
    expect(fake.calls).not.toContain(UNSERVE)
    expect(fake.state.serve).toBe(fixture('serve-other'))
    expect(tailnet.state).toEqual({ kind: 'off' })
  })

  it('读不出转发配置时不动，写明，读得出了再撤', async () => {
    const { fake, tailnet } = await offWhileDown((state) => {
      state.serve = 'oops'
    })
    expect(message(tailnet)).toContain('无法确认转发配置')
    await reconnect()
    expect(fake.calls).not.toContain(UNSERVE)
    fake.state.serve = fixture('serve-ours')
    await settle(FIRST_CHECK_MS * 2 + SETTLE_MS)
    expect(fake.state.serve).toBe('null')
    expect(tailnet.state).toEqual({ kind: 'off' })
  })

  it('撤销失败会再试', async () => {
    const { fake, tailnet } = await offWhileDown((state) => {
      state.offFails = true
    })
    expect(message(tailnet)).toContain('撤销失败')
    fake.state.offFails = false
    await reconnect()
    expect(fake.state.serve).toBe('null')
    expect(tailnet.state).toEqual({ kind: 'off' })
  })

  it('缺少 MagicDNS 时等主机名恢复后再撤，证书关闭不影响撤销', async () => {
    for (const status of ['status-no-magicdns', 'status-no-https']) {
      const { fake, tailnet } = await offWhileDown((state) => {
        state.status = fixture(status)
      })
      if (status === 'status-no-magicdns') {
        expect(fake.state.serve).not.toBe('null')
        fake.state.status = fixture('status-running')
        await reconnect()
      }
      expect(fake.state.serve).toBe('null')
      expect(tailnet.state).toEqual({ kind: 'off' })
    }
  })

  it('发布过之后找不到 tailscale，写明，找到后撤掉', async () => {
    const { fake, tailnet } = await offWhileDown((state) => {
      state.missing = true
    })
    expect(message(tailnet)).toContain('未找到 tailscale 命令')
    fake.state.missing = false
    await reconnect()
    expect(fake.state.serve).toBe('null')
  })

  it('环境变量不让执行时不碰 tailscale，写明还没撤', async () => {
    const run = vi.fn(refuseTailscale())
    const marks = memoryMarks('removing')
    const tailnet = new Tailnet({ run, localPort: 9010, allowed: false, marks })
    void tailnet.apply(false)
    tailnet.check()
    await settle(SLOWEST_CHECK_MS)
    expect(message(tailnet)).toContain('DFS_CONSOLE_TAILSCALE=off')
    expect(marks.read()).toBe('removing')
    expect(run).not.toHaveBeenCalled()
  })

  it('记号存在库里，重开还在', () => {
    const dir = tempDir()
    const db = openDataDir(dir.dir)
    try {
      expect(serveMarkStore(db).read()).toBeNull()
      serveMarkStore(db).write('published')
      serveMarkStore(db).write('removing')
      expect(serveMarkStore(db).read()).toBe('removing')
      serveMarkStore(db).write(null)
      expect(serveMarkStore(db).read()).toBeNull()
    } finally {
      db.close()
      dir.remove()
    }
  })
})

describe('DFS_CONSOLE_TAILSCALE=off', () => {
  it('拒绝执行任何 tailscale 命令', async () => {
    await expect(refuseTailscale()(['status', '--json'], 1000)).rejects.toBeInstanceOf(TailscaleCommandError)
  })
})
