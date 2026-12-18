import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { copyOf } from '@dfs/contracts'
import { serviceCopy } from '../copy/service.ts'
import { layoutOf } from '../server-update/layout.ts'
import { pruneVersions } from '../server-update/switcher.ts'
import { readInstallRecord, readPackageVersion, versionDirName, writeInstallRecord } from './install.ts'
import { pointerStyle, readPointer, writePointer } from './pointer.ts'
import { checkSetup } from './setup-check.ts'
import { DEFAULT_PORT, DEFAULT_UNIT, type InstallPlan } from './unit.ts'

function defaultPlan(prefix: string, dataDir: string): InstallPlan {
  return {
    prefix,
    stateDir: join(prefix, 'state'),
    unit: DEFAULT_UNIT,
    unitDir: '',
    linkDir: null,
    dataDir,
    port: DEFAULT_PORT,
    channel: '',
  }
}

export function planOfRecord(prefix: string, record = readInstallRecord(prefix)): InstallPlan {
  if (!record) throw new Error(copyOf(serviceCopy).notInstalled)
  return {
    prefix,
    stateDir: record.stateDir,
    unit: record.unit || DEFAULT_UNIT,
    unitDir: record.unitDir,
    linkDir: record.linkDir,
    dataDir: record.dataDir,
    port: record.port,
    channel: record.channel ?? '',
  }
}

interface SetupService {
  running(): Promise<boolean>
  stop(): Promise<void>
  start(): Promise<void>
}

export async function setupPackage(options: {
  prefix: string
  packageRoot: string
  platform: string
  dataDir: string
  service: (plan: InstallPlan) => SetupService
  log: (line: string) => void
}) {
  const { prefix, packageRoot, platform, dataDir, service, log } = options
  const here = versionDirName(readPackageVersion(packageRoot))
  const record = platform === 'win32' ? checkSetup(prefix) : readInstallRecord(prefix)
  const plan = record ? planOfRecord(prefix, record) : defaultPlan(prefix, dataDir)
  const style = pointerStyle(platform)
  const before = readPointer(prefix, 'current', style)
  const switching = before !== here
  const manager = service(plan)
  const restart = switching && (await manager.running())
  if (switching && platform === 'win32') checkSetup(prefix)
  if (restart) {
    await manager.stop()
    if (platform === 'win32') checkSetup(prefix)
  }
  mkdirSync(plan.stateDir, { recursive: true })
  writeInstallRecord(plan)
  if (switching) {
    writePointer(prefix, 'previous', before, style)
    writePointer(prefix, 'current', here, style)
  }
  const layout = layoutOf(prefix, packageRoot)
  if (layout) pruneVersions({ layout, log })
  if (restart) await manager.start()
  log(copyOf(serviceCopy).setupDone(here, plan.dataDir))
}
