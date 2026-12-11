import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { refuseTailscale, Tailnet, type TailnetState } from './tailnet.ts'
import { type CommandResult, TailscaleCommandError, type TailscaleRunner } from './tailscale.ts'
import { until } from './testing.ts'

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
  }
  const calls: string[] = []
  const run: TailscaleRunner = async (args) => {
    calls.push(args.join(' '))
    await new Promise((resolve) => setTimeout(resolve, 5))
    if (start.missing) throw new TailscaleCommandError('missing', 'spawn tailscale ENOENT')
    if (args[0] === 'status') return ok(state.status)
    if (args[0] === 'serve' && args[1] === 'status') return ok(state.serve)
    if (args[0] === 'serve' && args.at(-1) === 'off') {
      if (start.offFails) return { code: 1, stdout: '', stderr: 'boom' }
      state.serve = 'null'
      return ok('')
    }
    if (args[0] === 'serve') {
      await start.hold
      state.serve = fixture('serve-ours')
      return ok('')
    }
    throw new Error(`没准备 ${args.join(' ')}`)
  }
  return { run, calls, state }
}

function track(tailnet: Tailnet) {
  const states: TailnetState['kind'][] = []
  tailnet.onChange((state) => states.push(state.kind))
  return states
}

const SERVE = 'serve --bg --https=443 http://127.0.0.1:9010'
const UNSERVE = 'serve --https=443 off'

describe('打开远程访问', () => {
  it('443 空着时配上 serve，得到地址', async () => {
    const fake = fakeTailscale()
    const tailnet = new Tailnet({ run: fake.run, localPort: 9010 })
    const states = track(tailnet)
    await tailnet.apply(true)
    expect(fake.calls).toEqual(['status --json', 'serve status --json', SERVE])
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
    expect(message).toContain('在设置中关闭再开启远程访问')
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
    expect(fake.calls).toEqual(['status --json', 'serve status --json', UNSERVE])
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

  it('撤不掉时写明手动执行的命令', async () => {
    const fake = fakeTailscale({ serve: 'serve-ours', offFails: true })
    const tailnet = new Tailnet({ run: fake.run, localPort: 9010 })
    await tailnet.apply(true)
    await tailnet.apply(false)
    expect(tailnet.state).toEqual({
      kind: 'problem',
      message: '撤销 tailscale serve 失败：请手动执行 tailscale serve --https=443 off 查看原因',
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

describe('DFS_CONSOLE_TAILSCALE=off', () => {
  it('拒绝执行任何 tailscale 命令', async () => {
    await expect(refuseTailscale()(['status', '--json'], 1000)).rejects.toBeInstanceOf(TailscaleCommandError)
  })
})
