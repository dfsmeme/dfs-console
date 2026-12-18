import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { ControlSocket } from '../control-socket.ts'
import { takeDataLock } from '../data-dir-lock.ts'
import { tempDir } from '../testing.ts'
import { writeInstallRecord, writeUnit } from './install.ts'
import { LoginItemError } from './login-item.ts'
import { checkedManager, checkUnitWrite, managedLogin, withUnitLock } from './managed-login.ts'
import { writePointer } from './pointer.ts'
import type { Systemctl } from './systemd.ts'
import { installPlan, SERVER_ENTRY } from './unit.ts'

it.skipIf(process.platform === 'win32')('托管自启只读写指向本安装和目录的单元，每次写前复核运行归属', async () => {
  const tmp = tempDir()
  const plan = installPlan(
    {
      prefix: tmp.dir,
      data: join(tmp.dir, 'data'),
      unitDir: join(tmp.dir, 'unit'),
      unit: 'dfs-iso-login',
      port: '45551',
    },
    {},
    tmp.dir,
  )
  const { prefix, dataDir, unit, port } = plan
  const version = join(prefix, 'versions', 'fixture')
  mkdirSync(join(version, SERVER_ENTRY, '..'), { recursive: true })
  writeFileSync(join(version, SERVER_ENTRY), 'fixture')
  writeFileSync(
    join(version, 'version.json'),
    JSON.stringify({
      version: '1.0',
      build: 'fixture',
      edition: SERVER_ENTRY.includes('personal') ? 'personal' : 'release',
    }),
  )
  writePointer(prefix, 'current', 'fixture', 'link')
  const file = join(plan.unitDir, `${unit}.service`)
  let loaded = false
  let pid = 0
  let override = ''
  const calls: string[] = []
  const manager: Systemctl = async ([action]) => {
    if (action !== 'show') {
      calls.push(action ?? '')
      return { ok: true, out: 'enabled' }
    }
    return {
      ok: true,
      out: [
        `Id=${unit}.service`,
        `LoadState=${loaded ? 'loaded' : 'not-found'}`,
        `FragmentPath=${loaded ? file : ''}`,
        `DropInPaths=${override}`,
        'NeedDaemonReload=no',
        `MainPID=${pid}`,
        `ActiveState=${pid ? 'active' : 'inactive'}`,
      ].join('\n'),
    }
  }
  const target = { ...plan, manager }
  const login = managedLogin(target, undefined, 'linux')
  let lock: ReturnType<typeof takeDataLock> | undefined
  let owner = prefix
  let onOwner: (() => void) | undefined
  const socket = new ControlSocket({
    dataDir,
    handlers: {
      pair: () => ({ text: '' }),
      actions: () => ({
        'service-owner': () => {
          onOwner?.()
          return { pid, instanceId: lock?.instanceId, prefix: owner }
        },
      }),
    },
  })
  try {
    await checkUnitWrite(plan, manager)
    writeInstallRecord(plan)
    writeUnit({ ...plan, dataDir: join(prefix, 'other') }, '/bin')
    loaded = true
    await expect(login.enabled()).rejects.toThrow(LoginItemError)
    expect((await checkedManager(target, 'linux')(['start'])).ok).toBe(false)
    await expect(login.set(false)).rejects.toThrow(LoginItemError)
    await expect(checkUnitWrite(plan, manager)).rejects.toThrow(LoginItemError)
    writeUnit({ ...plan, prefix: join(prefix, 'elsewhere') }, '/bin')
    await expect(login.set(true)).rejects.toThrow(LoginItemError)
    writeUnit(plan, '/has spaces:/bin')
    override = 'some.conf'
    await expect(login.set(false)).rejects.toThrow(LoginItemError)
    override = ''
    pid = process.pid
    await expect(login.set(false)).rejects.toThrow(LoginItemError)
    expect(calls).toEqual([])
    pid = 0
    await checkUnitWrite(plan, manager)
    expect((await checkedManager(target, 'linux')(['start'])).ok).toBe(true)
    expect(await login.enabled()).toBe(true)
    await login.set(false)
    pid = process.pid
    lock = takeDataLock(dataDir, port, 'service')
    await socket.start()
    await login.set(true)
    expect((await checkedManager(target, 'linux')(['start'])).ok).toBe(false)
    const foreign = { ...plan, prefix: join(prefix, 'other') }
    for (const change of [
      () => writeUnit(foreign, '/bin'),
      () => {
        override = 'other.conf'
      },
      () => {
        pid = 0
      },
      () => writeInstallRecord({ ...plan, stateDir: join(prefix, 'another') }),
    ]) {
      onOwner = change
      await expect(login.set(false)).rejects.toThrow(LoginItemError)
      writeUnit(plan, '/bin')
      writeInstallRecord(plan)
      override = ''
      pid = process.pid
    }
    onOwner = () => writeUnit(foreign, '/bin')
    await expect(login.enabled()).rejects.toThrow(LoginItemError)
    writeUnit(plan, '/bin')
    onOwner = undefined
    await withUnitLock(plan.unitDir, async () => {
      await expect(login.set(false)).rejects.toThrow(LoginItemError)
      expect((await checkedManager(target, 'linux')(['reset-failed'])).ok).toBe(false)
    })
    owner = join(prefix, 'other')
    await expect(login.set(false)).rejects.toThrow(LoginItemError)
    expect(calls).toEqual(['start', 'is-enabled', 'disable', 'enable'])
  } finally {
    socket.close()
    lock?.release()
    tmp.remove()
  }
})
