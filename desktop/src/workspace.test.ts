import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DATA_DIR_LOCK_FILE, type DataDirLock } from '@dfs/contracts/desktop'
import { desktopExecutable, type LocalConsole, localChoices, localLock } from '@dfs/contracts/local-console'
import type { LocalWorkspace } from '@dfs/contracts/local-control'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { workspaceVerifier } from './workspace.ts'

let root: string
let prefix: string
let alias: string
let other: string
let lockFile: string
let selected: LocalConsole
const port = 39664

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'dfs workspace '))
  const dataDir = join(root, '工作 台')
  prefix = join(root, '甲', '程序 目录')
  other = join(root, '乙', '程序 目录')
  alias = join(root, '整前缀 别名')
  const lockDir = join(dataDir, DATA_DIR_LOCK_FILE)
  lockFile = join(lockDir, 'owner.json')
  mkdirSync(lockDir, { recursive: true })
  for (const dir of [prefix, other]) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'install.json'), JSON.stringify({ dataDir, port }))
  }
  symlinkSync(prefix, alias, 'junction')
  const selection = localChoices({ DFS_CONSOLE_SERVER_PREFIX: alias, DFS_CONSOLE_HOME: dataDir }, root, 'linux')
  if (!selection.selected) throw new Error('missing selection')
  selected = selection.selected
  expect(selected.prefix).toBe(alias)
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

function writeLock(patch: Partial<DataDirLock> = {}) {
  writeFileSync(
    lockFile,
    JSON.stringify({
      pid: 12345,
      port,
      kind: 'service',
      startedAt: 1234,
      instanceId: 'one',
      command: 'fixture',
      cwd: prefix,
      ...patch,
    }),
  )
  const lock = localLock(selected.dataDir)
  if (!lock) throw new Error('missing lock')
  return lock
}

function response(patch: Partial<LocalWorkspace> = {}): LocalWorkspace {
  return {
    pid: 12345,
    port,
    instanceId: 'one',
    prefix,
    executable: null,
    version: 'fixture',
    name: 'local',
    fingerprint: 'local',
    projects: [],
    peers: [],
    ...patch,
  }
}

function verifier(info: LocalWorkspace, target = selected, onReply = () => {}) {
  const workspace = vi.fn(async () => {
    onReply()
    return { ok: true as const, value: info }
  })
  const verifyLegacy = vi.fn(async (_signature: string) => {})
  return { verify: workspaceVerifier(target, { workspace, verifyLegacy }), workspace, verifyLegacy }
}

describe('窗口核实本机安装', () => {
  it('整前缀别名和真实路径可以双向确认，保持原选择', async () => {
    const holder = writeLock()
    for (const [expected, actual] of [
      [prefix, prefix],
      [alias, prefix],
      [prefix, alias],
      [alias, alias],
    ] as const) {
      const info = response({ prefix: actual })
      const { verify, verifyLegacy } = verifier(info, { ...selected, prefix: expected })
      expect(await verify(holder)).toBe(info)
      expect(verifyLegacy).not.toHaveBeenCalled()
    }
    expect(selected.prefix).toBe(alias)
  })
  it('路径必须能解析到目录，不能接另一安装或同名目录', async () => {
    const holder = writeLock()
    const missing = join(root, '失效')
    const broken = join(root, '断链')
    symlinkSync(missing, broken, 'junction')
    for (const path of [other, null, missing, broken, join(prefix, 'install.json'), 'relative']) {
      expect(await verifier(response({ prefix: path })).verify(holder)).toBeNull()
      if (path && path !== other)
        expect(await verifier(response({ prefix: path }), { ...selected, prefix: path }).verify(holder)).toBeNull()
    }
  })
  it.each(['alias', 'directory'] as const)('回复前 %s 被换掉，即使两边文字相同也不接入', async (issue) => {
    const holder = writeLock()
    const { verify } = verifier(response({ prefix: alias }), selected, () => {
      if (issue === 'alias') {
        rmSync(alias)
        symlinkSync(other, alias, 'junction')
      } else {
        renameSync(prefix, join(root, 'old'))
        renameSync(other, prefix)
      }
    })
    expect(await verify(holder)).toBeNull()
  })
  it.each([
    { pid: 23456 },
    { port: port + 1 },
    { instanceId: 'other' },
    { instanceId: undefined },
    { executable: 'other' },
  ])('拒绝工作台回复错位 %j', async (patch) => {
    const { verify, verifyLegacy } = verifier(response(patch))
    expect(await verify(writeLock())).toBeNull()
    expect(verifyLegacy).not.toHaveBeenCalled()
  })
  it('不能把管理器拒绝当作旧版，也不接入其他端口或角色', async () => {
    const legacy = vi.fn(async () => {})
    const verify = workspaceVerifier(selected, {
      workspace: async () => ({ ok: false, reason: 'absent', message: 'fixture' }),
      verifyLegacy: legacy,
    })
    expect(await verify(writeLock())).toBeNull()
    expect(legacy).not.toHaveBeenCalled()
    expect(await verifier(response()).verify(writeLock({ kind: 'desktop' }))).toBeNull()
    expect(await verifier(response({ port: port + 1 })).verify(writeLock({ port: port + 1 }))).toBeNull()
    expect(await verifier(response({ instanceId: '' })).verify(writeLock({ instanceId: '' }))).toBeNull()
  })
  it.each([
    null,
    { instanceId: 'other' },
    { pid: 23456 },
    { port: port + 1 },
    { startedAt: 5678 },
    { kind: 'desktop' },
  ] as const)('拒绝回复前锁丢失或改变 %j', async (changed) => {
    const holder = writeLock()
    const { verify } = verifier(response(), selected, () => {
      if (changed) writeLock(changed)
      else rmSync(lockFile)
    })
    expect(await verify(holder)).toBeNull()
  })
  it('无实例标记的旧服务须经原状态命令核实并复读锁', async () => {
    const holder = writeLock({ instanceId: undefined })
    const { verify, workspace, verifyLegacy } = verifier(response())
    expect(await verify(holder)).toEqual({})
    expect(verifyLegacy).toHaveBeenCalledWith(JSON.stringify([holder.pid, port, holder.startedAt]))
    verifyLegacy.mockRejectedValueOnce(new Error('unknown'))
    expect(await verify(holder)).toBeNull()
    verifyLegacy.mockImplementationOnce(async () => {
      writeLock()
    })
    expect(await verify(holder)).toBeNull()
    expect(workspace).not.toHaveBeenCalled()
  })
  it('自带工作台只接入本程序，不能借旧服务分支跳过实例检查', async () => {
    const target = { ...selected, prefix: null }
    const holder = writeLock({ kind: 'desktop' })
    const info = response({ prefix: null, executable: desktopExecutable(), launchId: 'desktop' })
    const { verify, verifyLegacy } = verifier(info, target)
    expect(await verify(holder)).toBe(info)
    expect(await verifier({ ...info, executable: 'other' }, target).verify(holder)).toBeNull()
    expect(await verifier({ ...info, prefix }, target).verify(holder)).toBeNull()
    expect(await verify(writeLock({ kind: 'desktop', instanceId: undefined }))).toBeNull()
    expect(verifyLegacy).not.toHaveBeenCalled()
  })
})
