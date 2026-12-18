import type { DataDirLock } from '@dfs/contracts/desktop'
import { describe, expect, it } from 'vitest'
import { CONFIRM_EXIT } from './exit-codes.ts'
import type { InstallRecord } from './install.ts'
import { type LauncherDeps, launch, launchTrial } from './launcher.ts'

const record: InstallRecord = {
  unit: 'dfs-console-server',
  unitDir: '',
  stateDir: 'C:\\p\\state',
  dataDir: 'C:\\Users\\张三\\.dfs-console',
  port: 9010,
  linkDir: null,
}

interface World {
  state: string
  serverPid: number
  holder: DataDirLock | null
  portFree: boolean
  startOk: boolean
  readyAfter: number
  browser: boolean
  cli: { code: number | null; out: string }[]
}

function world(patch: Partial<World> = {}) {
  const w: World = {
    state: 'inactive',
    serverPid: 0,
    holder: null,
    portFree: true,
    startOk: true,
    readyAfter: 1,
    browser: true,
    cli: [],
    ...patch,
  }
  const calls: string[] = []
  const messages: { text: string; kind: string }[] = []
  const opened: string[] = []
  let polls = 0
  const deps: LauncherDeps = {
    record,
    manager: async (args) => {
      calls.push(args.join(' '))
      if (args[0] === 'is-active') {
        if (w.state === 'activating' && ++polls >= w.readyAfter && w.readyAfter >= 0) {
          w.state = 'active'
          w.serverPid = 501
          w.holder = { pid: 501, kind: 'service', port: 9010 } as DataDirLock
        }
        return { ok: true, out: w.state }
      }
      if (args[0] === 'show') return { ok: true, out: String(w.serverPid) }
      if (args[0] === 'start') {
        if (!w.startOk) return { ok: false, out: 'spawn ENOENT' }
        w.state = 'activating'
        return { ok: true, out: '' }
      }
      if (args[0] === 'stop') {
        w.state = 'inactive'
        return { ok: true, out: '' }
      }
      if (args[0] === 'status') return { ok: true, out: 'failed (exit 4)' }
      return { ok: true, out: '' }
    },
    control: async <T>(path: string) => {
      calls.push(`control ${path}`)
      if (w.state !== 'active') return { ok: false as const, reason: 'absent' as const, message: '' }
      return { ok: true as const, value: (path === '/pair' ? { text: '', code: 'ABCDEFGHJKLM' } : {}) as T }
    },
    holder: () => w.holder,
    portFree: async () => w.portFree,
    open: async (url) => {
      opened.push(url)
      return w.browser
    },
    message: async (text, kind) => {
      messages.push({ text, kind })
      return kind === 'question'
    },
    runCli: async (args) => {
      calls.push(`cli ${args.join(' ')}`)
      return w.cli.shift() ?? { code: 0, out: '' }
    },
    log: () => {},
    sleep: async () => {},
    readyMs: 50,
  }
  return { w, deps, calls, messages, opened }
}

describe('开始菜单的启动器', () => {
  it('没在跑：起看护进程，就绪后带一次性码打开本机地址', async () => {
    const { deps, calls, opened, messages } = world()
    expect(await launch('open', deps)).toBe(0)
    expect(calls).toContain('start --no-block')
    expect(opened).toEqual(['http://127.0.0.1:9010/pair#token=ABCDEFGHJKLM'])
    expect(messages).toEqual([])
  })

  it('已在跑：只开浏览器，不重起', async () => {
    const { deps, calls, opened } = world({
      state: 'active',
      serverPid: 501,
      holder: { pid: 501, kind: 'service', port: 9010 } as DataDirLock,
    })
    expect(await launch('open', deps)).toBe(0)
    expect(calls).not.toContain('start --no-block')
    expect(opened).toHaveLength(1)
  })

  it('数据目录被桌面版占着：弹框写明是桌面版，不起', async () => {
    const { deps, calls, messages } = world({
      holder: { pid: 77, kind: 'desktop', port: 9010, command: 'DFS Console.exe' } as DataDirLock,
    })
    expect(await launch('open', deps)).toBe(1)
    expect(calls).not.toContain('start --no-block')
    expect(messages[0]?.kind).toBe('error')
    expect(messages[0]?.text).toContain('桌面程序')
  })

  it('端口被占：弹框写明端口，不起', async () => {
    const { deps, calls, messages } = world({ portFree: false })
    expect(await launch('open', deps)).toBe(1)
    expect(calls).not.toContain('start --no-block')
    expect(messages[0]?.text).toContain('9010')
  })

  it('起来就退出（库打不开）：弹框带原因', async () => {
    const { deps, w, messages } = world()
    const manager = deps.manager
    deps.manager = async (args) => {
      if (args[0] === 'is-active' && w.state === 'activating') return { ok: true, out: 'failed' }
      return manager(args)
    }
    expect(await launch('open', deps)).toBe(1)
    expect(messages[0]?.text).toContain('exit 4')
  })

  it('一直没就绪：只提示失败，不停未核实的进程', async () => {
    const { deps, calls, messages } = world({ readyAfter: -1 })
    expect(await launch('open', deps)).toBe(1)
    expect(calls).not.toContain('stop')
    expect(messages).toHaveLength(1)
  })

  it('登录时起：不开浏览器，出错也不弹框', async () => {
    const ok = world()
    expect(await launch('login', ok.deps)).toBe(0)
    expect(ok.opened).toEqual([])
    const busy = world({ portFree: false })
    expect(await launch('login', busy.deps)).toBe(1)
    expect(busy.messages).toEqual([])
  })

  it('双击试用包：要确认的先问，答"是"才带 --confirm 再换；结果弹框', async () => {
    const { deps, calls, messages } = world({
      cli: [
        { code: CONFIRM_EXIT, out: '这一版要在主机上确认：\n库要升级' },
        { code: 0, out: '换好了 0.6.1' },
      ],
    })
    expect(await launchTrial('C:\\Users\\张三\\Downloads\\dfs-console-0.6.1.dfs-trial', deps)).toBe(0)
    expect(calls.filter((call) => call.startsWith('cli'))).toEqual([
      'cli update --from C:\\Users\\张三\\Downloads\\dfs-console-0.6.1.dfs-trial',
      'cli update --from C:\\Users\\张三\\Downloads\\dfs-console-0.6.1.dfs-trial --confirm',
    ])
    expect(messages.map((m) => m.kind)).toEqual(['question', 'info'])
  })

  it('双击试用包：没换成就弹错误框', async () => {
    const { deps, messages } = world({ cli: [{ code: 1, out: '签名对不上' }] })
    expect(await launchTrial('x.dfs-trial', deps)).toBe(1)
    expect(messages[0]).toMatchObject({ kind: 'error' })
    expect(messages[0]?.text).toContain('签名对不上')
  })
})
