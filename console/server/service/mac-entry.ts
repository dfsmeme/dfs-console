import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { copyOf, LANGUAGE_ENV, setAmbientLanguage } from '@dfs/contracts'
import { compareReleases } from '@dfs/updater/server-manifest'
import { launcherCopy } from '../copy/launcher.ts'
import { readPackageVersion, versionDirName } from './install.ts'
import { messageBox } from './message-box.ts'
import { systemLanguage } from './platform.ts'
import { readPointer } from './pointer.ts'
import { logLine } from './supervisor.ts'

export const MAC_PREFIX_NAME = 'dfs-console-server'

export function macPrefix(home: string) {
  return join(home, 'Library', 'Application Support', MAC_PREFIX_NAME)
}

export function bundledPackage(execPath: string) {
  return join(dirname(dirname(execPath)), 'Resources', 'package')
}

export function translocated(execPath: string) {
  return execPath.includes('/AppTranslocation/')
}

export function quarantineCommand(dir: string) {
  return ['/usr/bin/xattr', '-dr', 'com.apple.quarantine', dir]
}

export function needsSetup(current: string | null, bundled: string) {
  return current === null || compareReleases(bundled, current) > 0
}

export interface MacEntryDeps {
  execPath: string
  home: string
  argv: string[]
  run: (command: string[]) => { code: number | null; out: string }
  launch: (command: string[]) => Promise<number | null>
  message: (text: string) => Promise<unknown>
  log: (line: string) => void
}

export function placeBundled(packageDir: string, prefix: string, deps: Pick<MacEntryDeps, 'run' | 'log'>) {
  const name = versionDirName(readPackageVersion(packageDir))
  const versions = join(prefix, 'versions')
  const target = join(versions, name)
  if (existsSync(target)) return name
  mkdirSync(versions, { recursive: true })
  const temp = join(versions, `.${name}.${process.pid}.partial`)
  rmSync(temp, { recursive: true, force: true })
  cpSync(packageDir, temp, { recursive: true, verbatimSymlinks: true })
  const cleared = deps.run(quarantineCommand(temp))
  if (cleared.code !== 0) deps.log(cleared.out)
  renameSync(temp, target)
  return name
}

export async function macEntry(deps: MacEntryDeps): Promise<number> {
  const copy = copyOf(launcherCopy)
  const prefix = macPrefix(deps.home)
  if (translocated(deps.execPath)) deps.log(copy.translocated(deps.execPath))
  try {
    const name = placeBundled(bundledPackage(deps.execPath), prefix, deps)
    if (needsSetup(readPointer(prefix, 'current', 'link'), name)) {
      const done = deps.run([join(prefix, 'versions', name, 'bin', 'dfs-console'), 'setup', '--prefix', prefix])
      if (done.code !== 0) {
        deps.log(done.out)
        if (done.code !== 2) await deps.message(copy.startFailed(done.out.trim()))
        return done.code ?? 1
      }
    }
  } catch (error) {
    const text = copy.startFailed((error as Error).message)
    deps.log(text)
    await deps.message(text)
    return 1
  }
  return (
    (await deps.launch([join(prefix, 'current', 'bin', 'dfs-console'), 'launch', '--prefix', prefix, ...deps.argv])) ??
    1
  )
}

export async function runMacEntry() {
  const language = systemLanguage(process.env)
  setAmbientLanguage(language)
  process.env[LANGUAGE_ENV] = language
  const home = homedir()
  const logFile = join(macPrefix(home), 'state', 'launcher.log')
  const code = await macEntry({
    execPath: process.execPath,
    home,
    argv: process.argv.slice(2).filter((arg) => arg === '--login'),
    run: ([file, ...args]) => {
      const result = spawnSync(file ?? '', args, { encoding: 'utf8' })
      return { code: result.status, out: `${result.stdout ?? ''}${result.stderr ?? ''}${result.error?.message ?? ''}` }
    },
    launch: ([file, ...args]) =>
      new Promise((done) => {
        const child = spawn(file ?? '', args, { stdio: 'ignore' })
        child.once('error', () => done(null))
        child.once('exit', (code) => done(code))
      }),
    message: (text) => {
      const copy = copyOf(launcherCopy)
      return messageBox(text, { title: copy.title, kind: 'error', labels: { ok: copy.ok, yes: copy.yes, no: copy.no } })
    },
    log: (line) => {
      try {
        mkdirSync(dirname(logFile), { recursive: true })
      } catch {}
      logLine(logFile, line)
    },
  })
  process.exit(code)
}
