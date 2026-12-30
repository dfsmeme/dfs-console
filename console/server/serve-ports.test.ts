import { describe, expect, it } from 'vitest'
import { openDataDir } from './db.ts'
import { listeners, registeredPorts } from './serve-ports.ts'
import { savedPorts, serveMarkStore, Tailnet } from './tailnet.ts'
import { parseServeRoot, removeTailscaleServe, type TailscaleRunner } from './tailscale.ts'
import { tempDir } from './testing.ts'

const host = 'studio.example.ts.net'
const proxy = 'http://127.0.0.1:9010'
const other = 'http://127.0.0.1:3773'
const ok = (value: unknown) => ({ code: 0, stdout: JSON.stringify(value), stderr: '' })
function machine() {
  const sites: Record<string, { Handlers: Record<string, { Proxy: string }> }> = {}
  const tcp: Record<string, { HTTPS: boolean }> = {}
  const put = (port: number, target: string, path = '/') => {
    tcp[port] = { HTTPS: true }
    const site = sites[`${host}:${port}`] ?? { Handlers: {} }
    sites[`${host}:${port}`] = site
    site.Handlers[path] = { Proxy: target }
  }
  put(443, other)
  const writes: string[][] = []
  const state = { ignoreWrite: false, ignoreRemoval: false, reads: 0, race: 0, unknown: false, invalidRead: 0 }
  const run: TailscaleRunner = async (args) => {
    if (args[0] === 'status') return ok({ BackendState: 'Running', Self: { DNSName: host, CapMap: { https: null } } })
    if (args[1] === 'status') {
      state.reads++
      if (state.reads === state.race) put(9013, other)
      if (state.reads === state.invalidRead) return ok({ TCP: [] })
      return ok({ TCP: tcp, Web: sites })
    }
    writes.push(args)
    const port = Number(args.find((arg) => arg.startsWith('--https='))?.split('=')[1])
    if (args.at(-1) === 'off') {
      if (!state.ignoreRemoval) {
        const key = `${host}:${port}`
        delete sites[key].Handlers['/']
        if (!Object.keys(sites[key].Handlers).length) {
          delete sites[key]
          delete tcp[port]
        }
      }
    } else if (!state.ignoreWrite) put(port, proxy)
    return ok(null)
  }
  const options = {
    run,
    localPort: 9010,
    ports: async () =>
      state.unknown ? null : { blocked: new Set([9011, 9012]), preferred: [9010, 9011, 9012, 9013, 9014, 9015] },
  }
  return { put, sites, state, writes, options, root: (port: number) => sites[`${host}:${port}`]?.Handlers['/']?.Proxy }
}

describe('HTTPS 端口', () => {
  it('按登记范围、保留端口和监听状态筛选', () => {
    const info = registeredPorts(
      '[[project]]\nname="dfs-console"\nrange=[9010,9013]\nports=[{port=9010},{port=443}]\n[[reserved]]\nport=9012\n[[project]]\nname="other"\nrange=[9030,9031]',
    )
    expect(info.preferred).toEqual([9010, 9011, 9012, 9013])
    expect(info.blocked).toEqual(new Set([9010, 9012, 9030, 9031]))
    expect(() => registeredPorts('[[reserved]]\nport="bad"')).toThrow()
    expect(listeners('LISTEN 0 128 [::]:9011 [::]:*', 'linux')).toEqual(new Set([9011]))
    expect(listeners('tcp4 0 0 *.9012 *.* LISTEN', 'darwin')).toEqual(new Set([9012]))
    expect(listeners('TCP 0.0.0.0:9013 0.0.0.0:0 LISTENING', 'win32')).toEqual(new Set([9013]))
    expect(listeners('???', 'darwin')).toBeNull()
  })
  it('与其他根路径共存，切换、重启、关开保留同端口其他路径', async () => {
    const m = machine()
    const dir = tempDir()
    const db = openDataDir(dir.dir)
    try {
      const options = { ...m.options, marks: serveMarkStore(db) }
      const t = new Tailnet(options)
      await t.apply(true)
      expect(t.portInfo).toMatchObject({ port: 443, suggestion: 9013 })
      expect(m.writes).toEqual([])
      const change = t.changePort(9013, 443)
      expect(await t.changePort(9014, 443)).toHaveProperty('error')
      expect(await change).toEqual({})
      expect(t.state).toEqual({ kind: 'on', url: `https://${host}:9013/` })
      m.put(9013, other, '/other')
      m.state.ignoreRemoval = true
      await t.changePort(9014, 9013)
      expect(t.portInfo.warning).toContain('9013')
      expect(savedPorts(db)).toEqual({ port: 9014, pending: 9013 })
      m.state.ignoreRemoval = false
      const restarted = new Tailnet(options)
      await restarted.apply(true)
      expect(m.root(9013)).toBeUndefined()
      expect(m.sites[`${host}:9013`].Handlers['/other'].Proxy).toBe(other)
      expect(m.root(9014)).toBe(proxy)
      expect(restarted.portInfo.warning).toBeUndefined()
      await restarted.apply(false)
      expect(m.root(9014)).toBeUndefined()
      await restarted.apply(true)
      expect(m.root(9014)).toBe(proxy)
      expect(m.root(443)).toBe(other)
      expect(m.writes.filter((args) => args.includes('off')).every((args) => args.includes('--set-path=/'))).toBe(true)
      await restarted.apply(false)
      const count = m.writes.length
      await restarted.changePort(443, 9014)
      expect(m.writes).toHaveLength(count)
      expect(savedPorts(db).port).toBe(443)
    } finally {
      db.close()
      dir.remove()
    }
  })
  it('应用前被抢占，重选建议。回读失败和命令空成功都保留原入口', async () => {
    const m = machine()
    const t = new Tailnet(m.options)
    await t.apply(true)
    m.state.race = m.state.reads + 2
    expect(await t.changePort(9013, 443)).toMatchObject({ suggestion: 9014 })
    expect(m.writes).toEqual([])
    await t.changePort(9014, 443)
    for (const ignore of [true, false]) {
      m.state.ignoreWrite = ignore
      if (!ignore) m.state.invalidRead = m.state.reads + 3
      expect(await t.changePort(9015, 9014)).toHaveProperty('error')
      expect(t.portInfo.port).toBe(9014)
      expect(m.root(9014)).toBe(proxy)
      expect(m.root(9015)).toBeUndefined()
    }
    expect(m.root(9013)).toBe(other)
    expect(m.root(443)).toBe(other)
  })
  it('检查失败不给建议，环境变量关闭时不操作', async () => {
    const m = machine()
    m.state.unknown = true
    const t = new Tailnet(m.options)
    await t.apply(true)
    expect(t.portInfo.suggestion).toBeUndefined()
    expect(await t.changePort(9013, 443)).toHaveProperty('error')
    expect(m.writes).toEqual([])
    const locked = new Tailnet({ ...m.options, allowed: false })
    expect(await locked.changePort(9013, 443)).toHaveProperty('error')
    expect(locked.portInfo.port).toBe(443)
  })
  it('撤销前被换走就不写，同一目标若混有公网规则不宣称已关闭', async () => {
    const m = machine()
    m.put(9013, proxy)
    m.state.race = 2
    expect(await removeTailscaleServe({ ...m.options, port: 9013 })).toBe('gone')
    expect(m.writes).toEqual([])
    m.put(9013, proxy)
    const run: TailscaleRunner = async (args, timeout) => {
      if (args[1] === 'status')
        return ok({ TCP: { 9013: { HTTPS: true } }, Web: m.sites, AllowFunnel: { [`${host}:9013`]: true } })
      return m.options.run(args, timeout)
    }
    expect(await removeTailscaleServe({ ...m.options, port: 9013, run })).toBe('unreadable')
    expect(m.writes).toEqual([])
  })
  it('拒绝接管其他主机、前台、服务、Funnel 和带路径的代理', () => {
    const hp = `${host}:443`
    const ours = { TCP: { 443: { HTTPS: true } }, Web: { [hp]: { Handlers: { '/': { Proxy: proxy } } } } }
    for (const value of [
      { Foreground: { session: ours } },
      { Services: { 'svc:other': ours } },
      { ...ours, AllowFunnel: { [hp]: true } },
      { ...ours, Web: { 'other:443': ours.Web[hp] } },
      { ...ours, Web: { [hp]: { Handlers: { '/': { Proxy: `${proxy}/other` } } } } },
    ]) {
      expect(parseServeRoot(JSON.stringify(value), 9010, 443, host)?.kind).toBe('other')
    }
    for (const value of ['', '{"Web":1}', '{"TCP":[]}', '{"unknown":{}}'])
      expect(parseServeRoot(value, 9010)).toBeUndefined()
  })
})
