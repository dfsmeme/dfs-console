import { lstatSync, readFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { isDeepStrictEqual } from 'node:util'
import { copyOf } from '@dfs/contracts'
import { canonicalDir } from '@dfs/contracts/local-console'
import { callControl, controlTarget } from '../control-socket.ts'
import { serviceCopy } from '../copy/service.ts'
import { blockedStart, processAlive, readDataDirLock } from '../data-dir-lock.ts'
import { type InstallRecord, readInstallRecord, readPackageVersion } from './install.ts'
import { type LoginItem, LoginItemError, systemdLoginItem } from './login-item.ts'
import { pointedDir } from './pointer.ts'
import { type Systemctl, unconfirmedStart, unitPid, unitState } from './systemd.ts'
import { type InstallPlan, unitFile } from './unit.ts'

type Managed = Pick<InstallPlan, 'prefix' | 'dataDir' | 'port' | 'unit'> & { manager: Systemctl }

function mismatch(): never {
  throw new LoginItemError(copyOf(serviceCopy).mismatched)
}

async function definition(run: Systemctl, unit: string) {
  const name = `${unit}.service`
  const properties = 'Id,LoadState,ActiveState,MainPID,FragmentPath,DropInPaths,NeedDaemonReload'
  const result = await run(['show', `--property=${properties}`, '--all', name])
  const fields = new Map(
    result.out.split('\n').map((line) => {
      const index = line.indexOf('=')
      return [line.slice(0, index), line.slice(index + 1)] as const
    }),
  )
  if (
    !result.ok ||
    fields.get('Id') !== name ||
    fields.get('DropInPaths') !== '' ||
    fields.get('NeedDaemonReload') !== 'no'
  )
    mismatch()
  return fields
}

function singleFile(file: string) {
  const stat = lstatSync(file, { throwIfNoEntry: false })
  if (!stat) return false
  if (!stat.isFile() || stat.nlink !== 1) mismatch()
  return true
}

function unitBinding(target: Managed, file: string, stateDir: string) {
  if (!singleFile(file)) mismatch()
  const contents = readFileSync(file, 'utf8')
  const actual = contents.replace(/^Environment="PATH=(?:[^"\\]|\\.)*"$/m, 'Environment="PATH="')
  const current = join(target.prefix, 'current')
  const version = pointedDir(target.prefix, 'current', 'link')
  if (
    !version ||
    canonicalDir(version) !== canonicalDir(current) ||
    !lstatSync(version, { throwIfNoEntry: false })?.isDirectory()
  )
    mismatch()
  const edition = readPackageVersion(version).edition || 'personal'
  if (!['release', 'personal'].includes(edition)) mismatch()
  const entry = `app/console/dist-${edition}/server.js`
  const { prefix, dataDir, port } = target
  const legacy = { prefix, dataDir, port }
  if (
    (actual !== unitFile({ ...legacy, stateDir }, '', entry) && actual !== unitFile(legacy, '', entry)) ||
    !singleFile(join(version, entry))
  )
    mismatch()
  return { contents, version }
}

export async function withUnitLock<T>(unitDir: string, operation: () => Promise<T>): Promise<T> {
  if (!unitDir || !isAbsolute(unitDir)) mismatch()
  const file = join(unitDir, '.dfs-console-units.sqlite')
  const stat = lstatSync(file, { throwIfNoEntry: false })
  if (stat && (!stat.isFile() || stat.nlink !== 1 || stat.size !== 0)) mismatch()
  let db: DatabaseSync | undefined
  try {
    db = new DatabaseSync(file)
    db.exec('BEGIN IMMEDIATE')
  } catch {
    db?.close()
    throw new LoginItemError(copyOf(serviceCopy).unitBusy)
  }
  try {
    return await operation()
  } finally {
    db.close()
  }
}

function installation(target: Managed) {
  const record = readInstallRecord(target.prefix)
  if (
    !record ||
    record.unit !== target.unit ||
    record.port !== target.port ||
    canonicalDir(record.dataDir) !== canonicalDir(target.dataDir)
  )
    mismatch()
  return record
}

async function liveBinding(target: Managed, platform: string, record: InstallRecord) {
  const { unit, manager } = target
  let binding: { state: string | undefined; pid: number; contents?: string; version?: string }
  if (platform === 'linux') {
    const file = join(record.unitDir, `${unit}.service`)
    const fields = await definition(manager, unit)
    if (fields.get('LoadState') !== 'loaded' || fields.get('FragmentPath') !== file) mismatch()
    binding = {
      state: fields.get('ActiveState'),
      pid: Number(fields.get('MainPID') ?? NaN),
      ...unitBinding(target, file, record.stateDir),
    }
  } else {
    binding = { state: await unitState(manager, unit), pid: await unitPid(manager, unit) }
  }
  if (!isDeepStrictEqual(installation(target), record)) mismatch()
  return binding
}

async function verifyInstallation(target: Managed, platform: string, record: InstallRecord, self?: number) {
  const { prefix, dataDir, port } = target
  const initial = await liveBinding(target, platform, record)
  const { state, pid } = initial
  const holder = readDataDirLock(dataDir)
  if (!self && pid === 0 && (state === 'inactive' || state === 'failed') && !(holder && processAlive(holder.pid)))
    return
  if (
    state !== 'active' ||
    !holder ||
    holder.kind !== 'service' ||
    pid !== holder.pid ||
    !processAlive(pid) ||
    holder.port !== port ||
    (self && self !== pid)
  )
    mismatch()
  if (!holder.instanceId && platform === 'linux' && !self) return
  const reply = await callControl<{ pid: number; instanceId: string; prefix: string }>(
    controlTarget(dataDir),
    '/service-owner',
  )
  if (
    !reply.ok ||
    !holder.instanceId ||
    reply.value.pid !== pid ||
    reply.value.instanceId !== holder.instanceId ||
    !reply.value.prefix ||
    canonicalDir(reply.value.prefix) !== canonicalDir(prefix)
  )
    mismatch()
  const latest = await liveBinding(target, platform, record)
  if (!isDeepStrictEqual(initial, latest) || !processAlive(pid) || !isDeepStrictEqual(readDataDirLock(dataDir), holder))
    mismatch()
}

async function withInstallation<T>(
  target: Managed,
  platform: string,
  self: number | undefined,
  operation: () => Promise<T>,
) {
  const record = installation(target)
  const act = async () => {
    await verifyInstallation(target, platform, record, self)
    return operation()
  }
  if (platform !== 'linux') return act()
  if (!record.unitDir || !isAbsolute(record.unitDir)) mismatch()
  unitBinding(target, join(record.unitDir, `${record.unit}.service`), record.stateDir)
  return withUnitLock(record.unitDir, act)
}

export function checkedManager(target: Managed, platform: string): Systemctl {
  return async (args) => {
    if (args[0] === 'start' || args[0] === 'reset-failed') {
      let requested = false
      try {
        return await withInstallation(target, platform, undefined, async () => {
          const blocked = blockedStart(target.dataDir)
          if (blocked) return { ok: false, unconfirmed: true, out: blocked }
          requested = true
          return target.manager(args)
        })
      } catch (error) {
        if (requested && args[0] === 'start') return unconfirmedStart()
        return { ok: false, unconfirmed: true, out: (error as Error).message }
      }
    }
    return target.manager(args)
  }
}

export function managedLogin(target: Managed | null, self?: number, platform: string = process.platform): LoginItem {
  if (!target) return { enabled: async () => mismatch(), set: async () => mismatch() }
  const item = systemdLoginItem(target.unit, target.manager)
  return {
    enabled: () => withInstallation(target, platform, self, () => item.enabled()),
    set: (on) => withInstallation(target, platform, self, () => item.set(on)),
  }
}

export async function checkUnitWrite(plan: InstallPlan, manager: Systemctl) {
  const found = await definition(manager, plan.unit)
  const file = join(plan.unitDir, `${plan.unit}.service`)
  if (found.get('LoadState') === 'not-found' && found.get('FragmentPath') === '' && !singleFile(file)) {
    const blocked = blockedStart(plan.dataDir)
    if (blocked) throw new LoginItemError(blocked)
    return
  }
  const record = readInstallRecord(plan.prefix)
  if (!record || record.unit !== plan.unit || record.unitDir !== plan.unitDir) mismatch()
  await verifyInstallation({ ...record, prefix: plan.prefix, manager }, 'linux', record)
}
