import { mkdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { RELEASE_BUILD } from '../../shared/edition.ts'
import { checkedManager } from '../service/managed-login.ts'
import { writePointer } from '../service/pointer.ts'
import { supervisedServiceManager } from '../service/supervised-service.ts'
import { serverEnv } from '../service/supervisor.ts'
import { SERVER_ENTRY, unitFile } from '../service/unit.ts'
import { tempDir } from '../testing.ts'
import { checkLaunchState, serviceStartup } from './startup.ts'
import { SWITCH_FILE, writeSwitch } from './switch-record.ts'

const temps: ReturnType<typeof tempDir>[] = []
afterEach(() => {
  for (const temp of temps.splice(0)) temp.remove()
})

function fixture(platform = 'linux', custom = true) {
  const tmp = tempDir()
  temps.push(tmp)
  const prefix = join(tmp.dir, 'installed')
  const stateDir = custom ? join(tmp.dir, 'custom state') : join(prefix, 'state')
  const plan = { prefix, stateDir, dataDir: join(tmp.dir, 'data'), port: 33333, unit: 'test' }
  const version = '1.0+A'
  const dir = join(prefix, 'versions', version)
  const file = join(dir, SERVER_ENTRY)
  mkdirSync(dirname(file), { recursive: true })
  mkdirSync(stateDir, { recursive: true })
  writeFileSync(file, 'fixture')
  writeFileSync(
    join(dir, 'version.json'),
    JSON.stringify({
      name: 'dfs-console-server',
      version: '1.0',
      build: 'A',
      edition: RELEASE_BUILD ? 'release' : 'personal',
      platform,
      arch: process.arch,
    }),
  )
  const install = join(prefix, 'install.json')
  writeFileSync(install, JSON.stringify(plan))
  writePointer(prefix, 'current', version, platform === 'win32' ? 'file' : 'link')
  const record = join(stateDir, SWITCH_FILE)
  const backup = join(tmp.dir, 'backup')
  writeSwitch(record, {
    id: 'r1',
    step: 'recovery',
    resumeProtocol: 1,
    from: version,
    to: '1.1+B',
    fromDir: version,
    toDir: '1.1+B',
    previousDir: null,
    startedAt: 1,
    switchedAt: 2,
    updatedAt: 3,
    databases: { 'console.db': 9 },
    backup,
    reason: 'failed',
    verdict: { compatible: false, newer: ['console.db'], missing: [], unreadable: [] },
    outcome: {
      kind: 'kept-new',
      from: version,
      to: '1.1+B',
      at: 3,
      log: join(tmp.dir, 'log'),
      backups: backup,
      reason: 'failed',
    },
  })
  const env = { DFS_CONSOLE_SERVICE_PREFIX: prefix, DFS_CONSOLE_SERVICE_STATE: stateDir }
  const script = platform === 'win32' ? join('versions', version, SERVER_ENTRY) : join('current', SERVER_ENTRY)
  const read = (base = prefix, environment: NodeJS.ProcessEnv = env, resident = true) => {
    const entry = join(base, script)
    const module = realpathSync(entry)
    return serviceStartup(resolve(dirname(module), '../../..'), resident, plan, {
      entry,
      module,
      env: environment,
      platform,
    })
  }
  return { root: tmp.dir, prefix, dir, install, plan, record, file, read, env }
}

describe('由原始启动路径确认安装', () => {
  it.each(['版本', '总目录', '指针', '入口'])('%s链接到安装外不能退回普通开库', (what) => {
    const { root, prefix, dir, file, read, record } = fixture()
    const path =
      what === '版本' ? dir : what === '总目录' ? dirname(dir) : what === '指针' ? join(prefix, 'current') : file
    const outside = join(root, 'elsewhere')
    if (what === '指针') {
      rmSync(path)
      renameSync(dir, outside)
    } else renameSync(path, outside)
    symlinkSync(outside, path)
    for (const contents of [readFileSync(record, 'utf8'), '{']) {
      writeFileSync(record, contents)
      expect(() => read()).toThrow()
      expect(() => read(prefix, {})).toThrow()
      expect(read(prefix, {}, false)).toEqual({ layout: null, record: null })
      expect(readFileSync(record, 'utf8')).toBe(contents)
    }
  })

  it.each(['linux', 'win32', 'darwin'])('%s 原版恢复接受整个前缀别名及自定义状态，拒绝改指空目录', (platform) => {
    const { root, prefix, plan, env, read, install, record } = fixture(platform)
    const alias = join(root, 'alias')
    symlinkSync(prefix, alias)
    expect(read().record?.step).toBe('recovery')
    expect(read(alias, {}).record?.step).toBe('recovery')
    expect(read(alias, { ...env, DFS_CONSOLE_SERVICE_PREFIX: alias }).record?.step).toBe('recovery')
    const empty = join(root, 'empty')
    mkdirSync(empty)
    const original = readFileSync(record, 'utf8')
    writeFileSync(install, JSON.stringify({ ...plan, stateDir: empty }))
    expect(() => read()).toThrow()
    expect(readFileSync(record, 'utf8')).toBe(original)
  })
  it('新旧看护遇到原状态目录有未结记录不能用空目录替代', () => {
    const { root, prefix, read, plan, install, env } = fixture('win32', false)
    const empty = join(root, 'other')
    mkdirSync(empty)
    writeFileSync(install, JSON.stringify({ ...plan, stateDir: empty }))
    expect(() => read(prefix, {})).toThrow()
    expect(() => read(prefix, { ...env, DFS_CONSOLE_SERVICE_STATE: empty })).toThrow()
  })
  it('显式安装依据必须完整且与入口匹配', () => {
    const { prefix, env, root, read } = fixture()
    expect(() => read(prefix, { DFS_CONSOLE_SERVICE_PREFIX: prefix })).toThrow()
    expect(() => read(prefix, { ...env, DFS_CONSOLE_SERVICE_PREFIX: root })).toThrow()
  })
  it('启动器与真实包和实际架构必须一致，普通源码、解包和桌面入口保留原行为', () => {
    const { env, root, prefix, plan, read, dir, file } = fixture()
    const versionFile = join(dir, 'version.json')
    const version = JSON.parse(readFileSync(versionFile, 'utf8'))
    for (const patch of [
      { platform: 'darwin' },
      { arch: process.arch === 'arm64' ? 'x64' : 'arm64' },
      { edition: RELEASE_BUILD ? 'personal' : 'release' },
    ]) {
      writeFileSync(versionFile, JSON.stringify({ ...version, ...patch }))
      expect(() => read(prefix, {})).toThrow()
    }
    writeFileSync(versionFile, JSON.stringify(version))
    for (const entry of [join(root, 'src', 'main.ts'), join(root, 'unpacked', SERVER_ENTRY)]) {
      const launch = { entry, module: entry, env: {} }
      expect(serviceStartup(join(root, 'unpacked'), true, plan, launch).layout).toBeNull()
      expect(() => serviceStartup(dir, true, plan, { ...launch, module: file })).toThrow()
      expect(serviceStartup(dir, false, plan, { ...launch, env }).layout).toBeNull()
    }
  })

  it('旧 Linux 单元仍受管，新单元状态目录错位时不发送启动请求', async () => {
    const { root, plan, install } = fixture()
    const unitDir = join(root, 'units')
    mkdirSync(unitDir)
    const file = join(unitDir, `${plan.unit}.service`)
    const { prefix, port, dataDir } = plan
    const legacy = unitFile({ prefix, port, dataDir }, '/bin')
    const unit = unitFile(plan, '/bin')
    expect(legacy).not.toContain('DFS_CONSOLE_SERVICE_STATE')
    const requests: string[] = []
    const run = checkedManager(
      {
        ...plan,
        manager: async ([action]) => {
          if (action === 'show')
            return {
              ok: true,
              out: [
                `Id=${plan.unit}.service`,
                'LoadState=loaded',
                `FragmentPath=${file}`,
                'DropInPaths=',
                'NeedDaemonReload=no',
                'MainPID=0',
                'ActiveState=inactive',
              ].join('\n'),
            }
          requests.push(action ?? '')
          return { ok: true, out: '' }
        },
      },
      'linux',
    )
    writeFileSync(install, JSON.stringify({ ...plan, unitDir }))
    for (const text of [legacy, unit]) {
      writeFileSync(file, text)
      expect((await run(['start'])).ok).toBe(true)
    }
    writeFileSync(install, JSON.stringify({ ...plan, unitDir, stateDir: root }))
    expect((await run(['start'])).ok).toBe(false)
    expect(requests).toEqual(['start', 'start'])
  })

  it.each(['darwin', 'win32'])('%s 管理器交给看护时固定真实前缀和自定义状态目录', async (platform) => {
    const { root, prefix, plan, install, record, read } = fixture(platform)
    const alias = join(root, 'alias')
    symlinkSync(prefix, alias)
    const empty = join(root, 'empty')
    mkdirSync(empty)
    const original = readFileSync(record, 'utf8')
    const events: string[] = []
    const run = supervisedServiceManager({
      ...plan,
      prefix: alias,
      platform,
      alive: () => false,
      control: { path: 'unused', tokenFile: 'unused' },
      loginItem: { enabled: async () => false, set: async () => {} },
      spawn: async (command, binding) => {
        events.push('supervise')
        expect(binding).toEqual({
          DFS_CONSOLE_SERVICE_PREFIX: realpathSync(prefix),
          DFS_CONSOLE_SERVICE_STATE: realpathSync(plan.stateDir),
        })
        expect(command.slice(-2)).toEqual(['--prefix', realpathSync(prefix)])
        checkLaunchState(prefix, plan.stateDir, binding)
        expect(read(alias, binding).record?.step).toBe('recovery')
        writeFileSync(install, JSON.stringify({ ...plan, stateDir: empty }))
        expect(() => checkLaunchState(prefix, empty, binding)).toThrow()
        expect(() => read(alias, binding)).toThrow()
        return { pid: 42 }
      },
    })
    await run(['start', '--no-block'])
    expect(events).toEqual(['supervise'])
    expect(readFileSync(record, 'utf8')).toBe(original)
  })

  it('单元和看护同时传入启动时确定的前缀及状态目录', () => {
    const { env, plan } = fixture()
    expect(serverEnv({ ...plan, env: {} })).toMatchObject(env)
    const unit = unitFile(plan, '/bin')
    for (const [key, value] of Object.entries(env)) expect(unit).toContain(`Environment="${key}=${value}"`)
  })
})
