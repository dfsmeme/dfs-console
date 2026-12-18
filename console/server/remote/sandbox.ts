import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { release } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { copyOf } from '@dfs/contracts'
import { parseVersion } from '../agents/env.ts'
import { remoteCopy } from '../copy/remote.ts'
import { BWRAP, linuxLaunch, macLaunch, SEATBELT, WSL_CODEX, WSL_EXEC, wslCommand } from './sandbox-platform.ts'

const PASSED_ENV = [
  'ACCESS_TOKEN',
  'OPENAI_API_KEY',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'TZ',
  'HTTPS_PROXY',
  'HTTP_PROXY',
  'NO_PROXY',
  'https_proxy',
  'http_proxy',
  'no_proxy',
]

export interface SandboxPlaces {
  executable: string
  home: string
  workDir: string
}

export interface SandboxLaunch {
  command: string
  args: string[]
  env: Record<string, string | undefined>
  cwd?: string
}

const say = () => copyOf(remoteCopy)

export function assertSandboxPath(path: string) {
  let parent = resolve(path)
  let stat = lstatSync(parent, { throwIfNoEntry: false })
  while (!stat) {
    const next = dirname(parent)
    if (next === parent) throw new Error(say().sandboxLink)
    parent = next
    stat = lstatSync(parent, { throwIfNoEntry: false })
  }
  if (stat.isSymbolicLink() || realpathSync(parent) !== parent || (stat.isFile() && stat.nlink !== 1))
    throw new Error(say().sandboxLink)
}

export function prepareSandboxDirectory(path: string) {
  assertSandboxPath(path)
  mkdirSync(path, { recursive: true, mode: 0o700 })
  assertSandboxPath(path)
}

export function assertSandboxSession({ home, workDir }: Pick<SandboxPlaces, 'home' | 'workDir'>) {
  assertSandboxPath(home)
  assertSandboxPath(workDir)
  if (dirname(home) !== dirname(workDir) || workDir === home || readdirSync(workDir).length)
    throw new Error(say().sandboxDirty)
  for (const entry of readdirSync(home, { withFileTypes: true })) {
    if (
      entry.isSymbolicLink() ||
      /^(config\.toml|hooks\.json|agents(\.override)?\.md|auth\.json|\.codex|\.agents|mcp\.json)$/i.test(entry.name)
    )
      throw new Error(say().sandboxDirty)
  }
}

function nativeProgram(executable: string) {
  const real = realpathSync(executable)
  const fd = openSync(real, 'r')
  try {
    const head = Buffer.alloc(2)
    readSync(fd, head, 0, 2, 0)
    if (head.toString('latin1') !== '#!') return real
  } finally {
    closeSync(fd)
  }
  const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64'
  const triple = arch + (process.platform === 'linux' ? '-unknown-linux-musl' : '-apple-darwin')
  const root = dirname(dirname(real))
  for (const base of [
    root,
    join(root, 'node_modules', '@openai', `codex-${process.platform}-${process.arch}`),
    join(dirname(root), `codex-${process.platform}-${process.arch}`),
  ]) {
    for (const binary of [join(base, 'vendor', triple, 'codex', 'codex'), join(base, 'vendor', triple, 'bin', 'codex')])
      if (existsSync(binary)) return realpathSync(binary)
  }
  throw new Error(say().sandboxNoCodex)
}

export function sandboxLaunch(
  places: SandboxPlaces,
  codexArgs: string[],
  env: Record<string, string | undefined>,
  platform: NodeJS.Platform = process.platform,
): SandboxLaunch {
  assertSandboxSession(places)
  const next: SandboxLaunch['env'] = {}
  for (const name of PASSED_ENV) if (env[name] !== undefined) next[name] = env[name]
  next.HOME = places.workDir
  next.TMPDIR = '/tmp'
  next.PATH = '/bin'
  next.CODEX_HOME = places.home
  next.CODEX_SQLITE_HOME = join(places.home, 'codex-state')
  if (platform === 'win32') return linuxLaunch(places, codexArgs, next, true)
  const native = { ...places, executable: nativeProgram(places.executable) }
  if (platform === 'darwin') return { ...macLaunch(native, codexArgs, next), cwd: places.workDir }
  if (platform === 'linux') return linuxLaunch(native, codexArgs, next, false)
  throw new Error(say().sandboxPlatform)
}

const SANDBOX_PROBE = `
test -f "$CODEX_HOME/probe" || exit 1
if test -r "$1" || test -r "$2"; then exit 2; fi
if printf test > "$3"; then exit 3; fi
if printf test > "$HOME/extra"; then exit 4; fi
printf checked
if (exit 0); then exit 5; fi
printf isolated
`

export function probePath(path: string) {
  if (process.platform !== 'win32') return path
  const result = spawnSync(wslCommand(), [...WSL_EXEC, '/usr/bin/wslpath', '-u', path], {
    env: { SystemRoot: process.env.SystemRoot },
    windowsHide: true,
    encoding: 'utf8',
    timeout: 15_000,
  })
  if (result.status !== 0 || !result.stdout.startsWith('/')) throw new Error(say().sandboxWindows)
  return result.stdout.trim()
}

export function probeSandbox(places: SandboxPlaces, secret: string, image: string, target: string) {
  assertSandboxSession(places)
  const program = { ...places, executable: '/bin/bash' }
  const env = { HOME: places.workDir, CODEX_HOME: places.home }
  const args = ['--noprofile', '--norc', '-c', SANDBOX_PROBE, 'probe', secret, image, target]
  const launch =
    process.platform === 'darwin'
      ? macLaunch(program, args, env)
      : linuxLaunch(program, args, env, process.platform === 'win32', true)
  const marker = join(places.home, 'probe')
  writeFileSync(marker, 'ok', { flag: 'wx' })
  try {
    const check = spawnSync(launch.command, launch.args, {
      env: launch.env,
      cwd: places.workDir,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15_000,
    })
    return probeIsolated(check)
  } finally {
    rmSync(marker, { force: true })
  }
}

export function probeIsolated(
  check: { stdout: string; stderr: string; status: number | null },
  platform: NodeJS.Platform = process.platform,
) {
  const forkDeniedStatus = platform === 'darwin' ? 128 : 254
  return (
    (check.stdout === 'checkedisolated' && check.status === 0) ||
    (check.stdout === 'checked' &&
      check.status === forkDeniedStatus &&
      /fork: (Operation not permitted|Permission denied)/.test(check.stderr))
  )
}

export function remoteCatalogArgs(places: SandboxPlaces) {
  const launch = sandboxLaunch(places, ['debug', 'models', '--bundled'], {})
  const result = spawnSync(launch.command, launch.args, {
    env: launch.env,
    cwd: launch.cwd,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    timeout: 15_000,
    windowsHide: true,
  })
  if (result.status !== 0) throw new Error(say().sandboxCatalog)
  let catalog: { models: Record<string, unknown>[] }
  try {
    catalog = JSON.parse(result.stdout)
    if (!Array.isArray(catalog.models) || !catalog.models.length) throw new Error()
    for (const model of catalog.models) {
      if (typeof model.slug !== 'string') throw new Error()
      delete model.tool_mode
      delete model.multi_agent_version
      delete model.multi_agent_reasoning_effort
      delete model.apply_patch_tool_type
      model.experimental_supported_tools = []
      model.node_repl_disabled = true
      model.shell_type = 'disabled'
    }
  } catch {
    throw new Error(say().sandboxCatalog)
  }
  const file = join(places.home, 'remote-models.json')
  const temp = `${file}.tmp`
  try {
    writeFileSync(temp, JSON.stringify(catalog), { flag: 'wx', mode: 0o600 })
    renameSync(temp, file)
  } finally {
    rmSync(temp, { force: true })
  }
  return [
    '-c',
    `model_catalog_json=${JSON.stringify(process.platform === 'win32' ? '/data/remote-models.json' : file)}`,
  ]
}

function stamp(path: string) {
  const real = realpathSync(path)
  const st = statSync(real, { bigint: true })
  return [real, st.dev, st.ino, st.size, st.mtimeNs, st.ctimeNs].join(':')
}

export function sandboxStamp(executable: string, platform: NodeJS.Platform = process.platform) {
  const parts = [platform, process.arch, release(), stamp(executable)]
  const template = { home: '/data', workDir: '/work', executable: '/codex' }
  switch (platform) {
    case 'linux':
      parts.push(stamp(nativeProgram(executable)), stamp(BWRAP), stamp('/bin/bash'))
      break
    case 'darwin':
      parts.push(stamp(nativeProgram(executable)), stamp(SEATBELT))
      break
    case 'win32': {
      const command = wslCommand()
      const result = spawnSync(
        command,
        [
          ...WSL_EXEC,
          '/bin/bash',
          '--noprofile',
          '--norc',
          '-c',
          '/usr/bin/uname -rm && exec /usr/bin/stat -Lc "%d:%i:%s:%z" "$@"',
          'dfs',
          BWRAP,
          WSL_CODEX,
          '/bin/bash',
          '/usr/bin/wslpath',
        ],
        {
          env: { SystemRoot: process.env.SystemRoot },
          encoding: 'utf8',
          timeout: 15_000,
          windowsHide: true,
        },
      )
      if (result.status !== 0 || result.stdout.trim().split('\n').length !== 5) throw new Error(say().sandboxWindows)
      parts.push(stamp(command), result.stdout)
      break
    }
    default:
      throw new Error(say().sandboxPlatform)
  }
  const policy =
    platform === 'darwin' ? macLaunch(template, [], {}) : linuxLaunch(template, [], {}, platform === 'win32')
  return createHash('sha256')
    .update(JSON.stringify([parts, policy.args, PASSED_ENV, SANDBOX_PROBE]))
    .digest('hex')
}

export type SandboxCheck = { ok: true; version: string; stamp: string } | { ok: false; reason: string }

export function checkSandbox(
  places: SandboxPlaces,
  platform: NodeJS.Platform = process.platform,
  run: typeof spawnSync = spawnSync,
): SandboxCheck {
  if (!existsSync(places.executable)) return { ok: false, reason: say().sandboxNoCodex }
  const failure = () =>
    platform === 'win32' ? say().sandboxWindows : platform === 'darwin' ? say().sandboxMac : say().sandboxLinux
  try {
    if (platform === 'linux' && !existsSync(BWRAP)) return { ok: false, reason: say().sandboxNoBwrap }
    if (platform === 'darwin' && !existsSync(SEATBELT)) return { ok: false, reason: say().sandboxMac }
    const launch = sandboxLaunch(places, ['--version'], {}, platform)
    const stamp = sandboxStamp(places.executable, platform)
    const result = run(launch.command, launch.args, {
      cwd: launch.cwd,
      env: launch.env,
      encoding: 'utf8',
      timeout: 15_000,
      windowsHide: true,
    })
    const version = result.status === 0 && parseVersion(String(result.stdout))
    if (!version) return { ok: false, reason: failure() }
    return { ok: true, version, stamp }
  } catch (error) {
    const reason = (error as Error).message
    return {
      ok: false,
      reason: [say().sandboxLink, say().sandboxDirty, say().sandboxNoCodex, say().sandboxPlatform].includes(reason)
        ? reason
        : failure(),
    }
  }
}
