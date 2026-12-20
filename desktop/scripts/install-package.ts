import { execFileSync, spawnSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { localChoices, localLock } from '@dfs/contracts/local-console'
import { callControl, controlTarget, type LocalWorkspace } from '@dfs/contracts/local-control'
import { verifiedVersion } from '@dfs/updater/data'
import { readInventory, requireDatabases, withInstallSnapshot } from '@dfs/updater/upgrade'
import { requestMacWindow, restoreMacWindow, swapMacApp } from './install-mac.ts'
import { alive, desktopEntry, linuxPaths, MAC_APP, packageName } from './install-plan.ts'

const { values } = parseArgs({
  options: {
    version: { type: 'string', default: '' },
    wait: { type: 'boolean', default: false },
    open: { type: 'boolean', default: false },
  },
})
const { version } = values
const desktopDir = new URL('../', import.meta.url).pathname
const mac = process.platform === 'darwin'
const packageFile = join(desktopDir, 'out', 'personal', packageName(version, process.platform, process.arch))
if (!existsSync(packageFile)) throw new Error(`没有安装包 ${packageFile}`)

const paths = linuxPaths(homedir(), process.env.XDG_DATA_HOME)
const app = mac ? MAC_APP : paths.app
const command = mac ? join(app, 'Contents', 'Resources', 'bin', 'dfs-console') : app
const staged = join(dirname(app), mac ? '.dfs-console.app.update' : '.dfs-console.AppImage.update')
const previous = `${app}.previous`

const selection = localChoices()
if (!selection.selected) throw new Error('这台电脑有多份工作台数据，先打开应用选好用哪一份')
const { dataDir, prefix } = selection.selected
if (prefix) throw new Error(`这台电脑还由常驻服务包管着数据目录（${prefix}），先卸掉它`)

const service = () => {
  const lock = localLock(dataDir)
  return lock && alive(lock.pid) ? lock : null
}

function windowPid() {
  try {
    const pid = Number(
      readlinkSync(join(dataDir, 'desktop', 'SingletonLock'))
        .split('-')
        .at(-1),
    )
    return alive(pid) ? pid : null
  } catch {
    return null
  }
}

async function until(done: () => boolean | Promise<boolean>, seconds: number, problem: string) {
  const deadline = Date.now() + seconds * 1000
  while (!(await done())) {
    if (Date.now() > deadline) throw new Error(problem)
    await sleep(300)
  }
}

function run(file: string, args: string[], env = process.env) {
  const { status, error } = spawnSync(file, args, { env, stdio: ['ignore', 'inherit', 'inherit'] })
  if (error) throw error
  return status === 0
}

function launchLinux(args: [] | ['--quit'] | ['start']) {
  return run('systemd-run', ['--user', '--collect', '--quiet', '--property=ExitType=cgroup', app, ...args])
}

async function quitWindowUnderInstallLock() {
  const pid = windowPid()
  if (pid) {
    const problem = '窗口没有退出，这台没装，还是原来的版本'
    if (mac) requestMacWindow(app, pid, 'quit')
    else launchLinux(['--quit'])
    await until(() => !windowPid() && (!mac || !alive(pid)), 60, problem)
  }
  checkPrevious()
}

function unpack() {
  rmSync(staged, { recursive: true, force: true })
  mkdirSync(dirname(app), { recursive: true })
  if (!mac) {
    copyFileSync(packageFile, staged)
    chmodSync(staged, 0o755)
    return
  }
  const mount = mkdtempSync(join(tmpdir(), 'dfs-dmg-'))
  execFileSync('hdiutil', ['attach', '-readonly', '-nobrowse', '-noautoopen', '-mountpoint', mount, packageFile], {
    stdio: 'ignore',
  })
  try {
    execFileSync('ditto', [join(mount, 'dfs-console.app'), staged])
  } finally {
    execFileSync('hdiutil', ['detach', '-force', mount], { stdio: 'ignore' })
  }
  execFileSync('codesign', ['--verify', '--deep', '--strict', staged])
}

function swap() {
  if (mac) {
    swapMacApp(app, staged, previous)
    execFileSync('codesign', ['--verify', '--deep', '--strict', app])
    return
  }
  if (existsSync(app)) renameSync(app, previous)
  renameSync(staged, app)
}

function integrate() {
  for (const file of [paths.entry, paths.icon, paths.command]) mkdirSync(dirname(file), { recursive: true })
  writeFileSync(paths.entry, desktopEntry(app))
  copyFileSync(join(desktopDir, 'resources', 'icon.png'), paths.icon)
  const link = lstatSync(paths.command, { throwIfNoEntry: false })
  if (link && !(link.isSymbolicLink() && readlinkSync(paths.command) === app))
    return console.log(`${paths.command} 是别的程序，没有换`)
  if (!link) symlinkSync(app, paths.command)
}

async function running() {
  const lock = service()
  if (!lock) return false
  const reply = await callControl<LocalWorkspace>(controlTarget(dataDir), '/workspace', { timeoutMs: 3000 })
  if (
    !reply.ok ||
    reply.value.version !== version ||
    reply.value.pid !== lock.pid ||
    reply.value.instanceId !== lock.instanceId ||
    reply.value.port !== lock.port
  )
    return false
  try {
    const page = await fetch(`http://127.0.0.1:${lock.port}/pair`, {
      signal: AbortSignal.timeout(3000),
      redirect: 'manual',
    })
    await page.body?.cancel()
    return page.status === 200 && service()?.instanceId === lock.instanceId
  } catch {
    return false
  }
}

function launch(window: boolean) {
  if (!mac) return launchLinux(window ? [] : ['start'])
  if (!window) return run(command, ['start'], { ...process.env, TMPDIR: undefined, CI: undefined })
  if (values.open) return run('/usr/bin/open', ['-g', '-a', app])
  restoreMacWindow(app)
  return true
}

async function verify(window: boolean, keep: boolean) {
  const problem = `新版没有起来：日志在 ${join(dataDir, 'logs')}，旧程序留在 ${previous}`
  if (!launch(window)) throw new Error(problem)
  await until(() => (!mac || !window || windowPid() !== null) && running(), 120, problem)
  if (window || keep) return
  if (!run(command, ['stop'])) throw new Error('新版起来了，但没有停下来')
}

function checkPrevious() {
  if (lstatSync(previous, { throwIfNoEntry: false }))
    throw new Error(`上次安装保留了旧程序，请先核实程序和数据库备份（${previous}）`)
}

if (!mac && !execFileSync('/sbin/ldconfig', ['-p'], { encoding: 'utf8' }).includes('libfuse.so.2'))
  throw new Error('打开 AppImage 要 libfuse2：Debian 13、Ubuntu 24.04 上先 sudo apt install libfuse2t64')

checkPrevious()
const before = { window: windowPid() !== null, service: service() !== null }
unpack()
try {
  const holder = service()
  if (holder) {
    const pid = mac && windowPid()
    if (pid) requestMacWindow(app, pid, 'check')
    const env = mac ? { ...process.env, DFS_DESKTOP_TARGET: holder.instanceId } : process.env
    if (!run(command, ['stop', ...(values.wait ? ['--wait'] : [])], env))
      throw new Error('没有停下来，这台没装，还是原来的版本')
  }
  await withInstallSnapshot(
    dataDir,
    selection.selected.port,
    version,
    (snapshot) => {
      console.log(`已核验升级前的数据库快照 ${snapshot.dir}`)
      swap()
    },
    quitWindowUnderInstallLock,
  )
} catch (error) {
  if (!existsSync(app) && existsSync(previous)) renameSync(previous, app)
  rmSync(staged, { recursive: true, force: true })
  throw error
}
if (!mac) integrate()
await verify(before.window || values.open, before.service)
const state = readInventory(dataDir)
if (!state || state.release !== version || state.pending)
  throw new Error(`数据库核验尚未完成，旧程序保留在 ${previous}`)
requireDatabases(dataDir, state.databases)
for (const name of Object.keys(state.databases)) verifiedVersion(join(dataDir, name))
rmSync(previous, { recursive: true, force: true })
console.log(`${app}：${version}`)
