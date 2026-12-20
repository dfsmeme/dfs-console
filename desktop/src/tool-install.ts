import { createHash } from 'node:crypto'
import { createWriteStream, existsSync, lstatSync } from 'node:fs'
import { chmod, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import {
  type InstallResult,
  NPM_PACKAGES,
  neededTool,
  SETUP_TOOLS,
  type SetupTool,
  type ToolChecks,
} from '@dfs/contracts/desktop'
import { execFileCommand, findExecutable, toolBin } from '@dfs/contracts/process'
import { mergePath } from './launch.ts'

const WINDOWS = { git: 'Git.Git', ffmpeg: 'Gyan.FFmpeg', tailscale: 'Tailscale.Tailscale' }
const GUIDES = {
  git: 'https://git-scm.com/downloads',
  ffmpeg: 'https://ffmpeg.org/download.html',
  tailscale: 'https://tailscale.com/download',
}
type SystemTool = keyof typeof WINDOWS

export function systemInstall(id: SystemTool, platform: NodeJS.Platform, exists = existsSync) {
  if (platform === 'win32') {
    const file = join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'WindowsApps', 'winget.exe')
    if (process.env.LOCALAPPDATA && exists(file))
      return {
        file,
        args: ['install', '--id', WINDOWS[id], '--exact', '--source', 'winget', '--no-upgrade', '--interactive'],
        source: 'WinGet',
      }
  }
  if (platform === 'darwin' && id === 'tailscale') return { source: 'pkgs.tailscale.com', pkg: true }
  if (platform === 'darwin' && id === 'git')
    return { file: '/usr/bin/xcode-select', args: ['--install'], source: 'Xcode Command Line Tools', handoff: true }
  if (platform === 'darwin' && id === 'ffmpeg') {
    const brew = ['/opt/homebrew/bin/brew', '/usr/local/bin/brew'].find(exists)
    if (brew) return { file: brew, args: ['install', 'ffmpeg'], source: 'Homebrew' }
  }
  if (platform === 'linux' && id !== 'tailscale' && exists('/usr/bin/pkexec') && exists('/usr/bin/apt-get'))
    return {
      file: '/usr/bin/pkexec',
      args: ['/usr/bin/apt-get', 'install', '-y', '--no-remove', '--no-upgrade', id],
      source: 'APT',
    }
  return { url: GUIDES[id], source: new URL(GUIDES[id]).hostname }
}

export function supportedTarget(platform: string, arch: string) {
  return (
    (platform === 'win32' && arch === 'x64') ||
    (['linux', 'darwin'].includes(platform) && ['x64', 'arm64'].includes(arch))
  )
}

const AGY = 'https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/'
const NODE = 'https://nodejs.org/dist/latest-v24.x/'

async function download(url: string) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(180_000) })
  if (!response.ok) throw new Error()
  return response
}

async function verifiedFile(url: string, file: string, algorithm: 'sha256' | 'sha512', digest: string) {
  const hash = createHash(algorithm)
  const body = (await download(url)).body
  if (!body) throw new Error()
  await pipeline(
    body,
    async function* (source) {
      for await (const chunk of source) {
        hash.update(chunk)
        yield chunk
      }
    },
    createWriteStream(file, { flags: 'wx' }),
  )
  if (hash.digest('hex') !== digest) throw new Error()
}

function run(file: string, args: string[], cwd: string, env: NodeJS.ProcessEnv) {
  return new Promise<void>((resolve, reject) => {
    execFileCommand(file, args, { cwd, env, windowsHide: true, timeout: 300_000 }, (error) =>
      error ? reject(error) : resolve(),
    ).stdin?.end()
  })
}

const windows = process.platform === 'win32'
const tar = windows ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : '/usr/bin/tar'

async function macTailscale(dataDir: string) {
  const base = 'https://pkgs.tailscale.com/stable/'
  const name = (await (await download(`${base}?mode=json`)).json()).MacZips?.['universal-package']
  if (typeof name !== 'string' || !/^Tailscale-\d+\.\d+\.\d+-macos\.pkg$/.test(name)) throw new Error()
  const digest = await (await download(`${base}${name}.sha256`)).text()
  const dir = await mkdtemp(join(dataDir, '.tailscale-'))
  try {
    const file = join(dir, name)
    await verifiedFile(base + name, file, 'sha256', digest.trim())
    await run('/usr/bin/open', ['-W', file], dir, process.env)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

async function installNode(dir: string, prefix: string, env: NodeJS.ProcessEnv) {
  const target = `${windows ? 'win' : process.platform}-${process.arch}.${windows ? 'zip' : 'tar.gz'}`
  const sums = await (await download(`${NODE}SHASUMS256.txt`)).text()
  const match = sums
    .split('\n')
    .map((line) => /^([a-f0-9]{64})\s+(node-v24\.\d+\.\d+-[a-z0-9.-]+)$/.exec(line))
    .find((row) => row?.[2].endsWith(`-${target}`))
  if (!match) throw new Error()
  const archive = join(dir, 'node.archive')
  await verifiedFile(NODE + match[2], archive, 'sha256', match[1])
  await run(tar, ['-xf', archive, '--strip-components', '1', '-C', prefix], dir, env)
  const bin = toolBin(prefix)
  env.PATH = mergePath(bin, env.PATH)
  for (const name of ['node', 'npm', 'npx']) {
    const command = findExecutable(name, { env: { PATH: bin } })
    if (!command) throw new Error()
    await run(command, ['--version'], dir, env)
  }
}

export function agySource(platform: string, arch: string, musl: boolean) {
  return `${AGY}${platform === 'win32' ? 'windows' : platform}_${arch === 'x64' ? 'amd64' : arch}${musl ? '_musl' : ''}.json`
}

async function installAgy(dir: string, prefix: string, env: NodeJS.ProcessEnv) {
  const musl =
    process.platform === 'linux' &&
    (existsSync('/lib/libc.musl-x86_64.so.1') || existsSync('/lib/libc.musl-aarch64.so.1'))
  const { url, sha512 } = await (await download(agySource(process.platform, process.arch, musl))).json()
  if (
    typeof url !== 'string' ||
    !url.startsWith('https://storage.googleapis.com/antigravity-public/antigravity-cli/') ||
    !/^[a-f0-9]{128}$/.test(sha512)
  )
    throw new Error()
  const bin = toolBin(prefix)
  await mkdir(bin, { recursive: true })
  const file = join(bin, windows ? 'agy.exe' : 'agy')
  if (url.endsWith('.tar.gz') && !windows) {
    const archive = join(dir, 'agy.tar.gz')
    await verifiedFile(url, archive, 'sha512', sha512)
    await run(tar, ['-xzf', archive, 'antigravity'], dir, env)
    await rename(join(dir, 'antigravity'), file)
  } else await verifiedFile(url, file, 'sha512', sha512)
  if (!windows) await chmod(file, 0o755)
}

const NODE_MARKER = '.dfs-node-v1'
const entry = (file: string) => lstatSync(file, { throwIfNoEntry: false })

function privateAction(root: string, id: SetupTool) {
  const target = join(root, id)
  if (entry(root)?.isSymbolicLink()) return 'occupied'
  const current = entry(target)
  if (!current) return 'private'
  return id === 'node' && current.isDirectory() && entry(join(target, NODE_MARKER))?.isFile() ? 'repair' : 'occupied'
}

async function installPrivate(
  id: 'node' | 'antigravity' | keyof typeof NPM_PACKAGES,
  root: string,
  path: string,
  action: 'private' | 'repair',
) {
  const target = join(root, id)
  await mkdir(root, { recursive: true, mode: 0o700 })
  const dir = await mkdtemp(join(root, '.install-'))
  try {
    const prefix = join(dir, 'package')
    await mkdir(prefix)
    const env: NodeJS.ProcessEnv = {
      PATH: windows ? path : '/usr/bin:/bin',
      HOME: dir,
      USERPROFILE: dir,
      TMPDIR: dir,
      TEMP: dir,
      TMP: dir,
      SystemRoot: process.env.SystemRoot,
      ComSpec: process.env.ComSpec,
    }
    if (id === 'node') {
      await installNode(dir, prefix, env)
      await writeFile(join(prefix, NODE_MARKER), '', { flag: 'wx' })
    } else if (id === 'antigravity') await installAgy(dir, prefix, env)
    else {
      const bin = toolBin(join(root, 'node'))
      env.PATH = mergePath(existsSync(bin) ? bin : null, path, env.PATH)
      const npm = findExecutable('npm', { env })
      if (!npm) return 'unavailable'
      const name = NPM_PACKAGES[id]
      await run(
        npm,
        [
          'install',
          '--global',
          '--prefix',
          prefix,
          '--registry=https://registry.npmjs.org/',
          '--userconfig',
          join(dir, 'user.npmrc'),
          '--globalconfig',
          join(dir, 'global.npmrc'),
          '--no-audit',
          '--no-fund',
          '--include=optional',
          id === 'claude' ? `--allow-scripts=${name}` : '--ignore-scripts',
          name,
        ],
        dir,
        env,
      )
      if (!findExecutable(id, { env: { PATH: toolBin(prefix) } })) throw new Error()
      if (id !== 'pi') {
        const pkg = join(prefix, windows ? '' : 'lib', 'node_modules', name)
        const native = join(pkg, 'node_modules', `${name}-${process.platform}-${process.arch}`)
        if (!existsSync(native) && !existsSync(`${native}-musl`)) throw new Error()
      }
    }
    if (privateAction(root, id) !== action) return 'unavailable'
    if (action === 'repair') {
      const backup = join(await mkdtemp(join(root, 'node-backup-')), 'node')
      await rename(target, backup)
      try {
        await rename(prefix, target)
      } catch (error) {
        await rename(backup, target)
        throw error
      }
    } else await rename(prefix, target)
    return 'installed'
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export function installRequest(value: unknown, page: string) {
  if (typeof value !== 'string' || !SETUP_TOOLS.some((id) => value === id)) return null
  const { pathname } = new URL(page)
  return /^\/(?:settings\/(?:onboarding|providers(?:\/(?:codex|pi|antigravity|claude))?))?$/.test(pathname)
    ? (value as SetupTool)
    : null
}

let installing = false
export async function installTool(
  id: SetupTool,
  dataDir: string,
  checks: () => Promise<ToolChecks>,
  loginPath: () => Promise<string | null>,
  confirm: (source: string, kind: 'system' | ReturnType<typeof privateAction> | 'guide') => Promise<boolean>,
  open: (url: string) => Promise<void>,
): Promise<InstallResult> {
  if (installing) return 'busy'
  if (!supportedTarget(process.platform, process.arch)) return 'unavailable'
  installing = true
  try {
    if (neededTool(await checks(), id) !== id) return 'unavailable'
    if (id === 'git' || id === 'ffmpeg' || id === 'tailscale') {
      const plan = systemInstall(id, process.platform)
      if (!(await confirm(plan.source, plan.url ? 'guide' : 'system'))) return 'cancelled'
      if (plan.url !== undefined) {
        await open(plan.url)
        return 'manual'
      }
      if (plan.pkg !== undefined) {
        await macTailscale(dataDir)
        return 'manual'
      }
      await run(plan.file, plan.args, dataDir, {
        ...process.env,
        HOMEBREW_NO_AUTO_UPDATE: '1',
        HOMEBREW_NO_INSTALL_UPGRADE: '1',
      })
      return plan.handoff ? 'manual' : 'installed'
    }
    const source = id === 'node' ? 'nodejs.org' : id === 'antigravity' ? 'Google · agy' : NPM_PACKAGES[id]
    const root = join(dataDir, 'tools')
    const action = privateAction(root, id)
    if (!(await confirm(source, action))) return 'cancelled'
    if (action === 'occupied') return 'occupied'
    return await installPrivate(id, root, mergePath(await loginPath(), process.env.PATH), action)
  } catch (error) {
    return ['EACCES', 'EPERM', 'EROFS'].includes(String((error as NodeJS.ErrnoException).code))
      ? 'permission'
      : 'failed'
  } finally {
    installing = false
  }
}
