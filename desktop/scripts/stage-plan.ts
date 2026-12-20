import { existsSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, relative, sep } from 'node:path'
import { keyIdOf } from '@dfs/updater/envelope'
import { parseVersion } from '@dfs/updater/version'
import type { Edition } from '../src/launch.ts'
import { releaseBaseOf } from '../src/update-manifest.ts'
import { DEFAULT_UPDATE_FEED, feedAllowed } from '../src/updates.ts'

export const APP_ID = 'com.dfs.console'

export const PRODUCT_NAME = 'DFS Console'

export const LINUX_INSTALL_NAME = 'dfs-console'

export const HOMEPAGE = 'https://github.com/dfsmeme'

const DEV_ONLY = new Set(['tsx', 'shadcn'])

export const REMOTION_PACKAGE = /^(remotion|@remotion\/.+)$/

interface PackageManifest {
  name?: string
  version?: string
  type?: string
  dependencies?: Record<string, string>
  [key: string]: unknown
}

export function stageDirOf(desktopDir: string, edition: Edition) {
  return join(desktopDir, 'build', `stage-${edition}`)
}

export function stagedDependencies(manifest: PackageManifest, edition: Edition): PackageManifest {
  const dependencies = Object.fromEntries(
    Object.entries(manifest.dependencies ?? {}).filter(
      ([name]) => !DEV_ONLY.has(name) && !(edition === 'release' && REMOTION_PACKAGE.test(name)),
    ),
  )
  const staged: PackageManifest = { name: manifest.name, version: manifest.version, private: true }
  if (manifest.type) staged.type = manifest.type
  if (manifest.exports) staged.exports = manifest.exports
  staged.dependencies = dependencies
  return staged
}

export function stageAppManifest(
  desktop: PackageManifest,
  edition: Edition,
  options: { version?: string; updateFeed?: string; updateKeys?: string[] } = {},
) {
  const version = options.version ?? desktop.version
  if (!version || !parseVersion(version)) throw new Error(`版本号看不懂：${version}（要写成 0.2.0 这样）`)
  const updateFeed = edition === 'release' ? (options.updateFeed ?? DEFAULT_UPDATE_FEED) : undefined
  if (updateFeed && !feedAllowed(updateFeed))
    throw new Error(`发布地址要用 https（本机测试可以用 http://127.0.0.1）：${updateFeed}`)
  if (updateFeed && !releaseBaseOf(updateFeed))
    throw new Error(`发布地址要以 /latest/download/update-v1.json 结尾：${updateFeed}`)
  const updateKeys = edition === 'release' ? (options.updateKeys ?? []) : []
  if (edition === 'release' && !updateKeys.length)
    throw new Error('发布版要有更新公钥：desktop/update-keys.json 里还没有正式公钥（测试用 --update-key）')
  for (const key of updateKeys) {
    try {
      keyIdOf(key)
    } catch {
      throw new Error(`更新公钥不对（要 base64 的 32 字节 Ed25519 公钥）：${key}`)
    }
  }
  return {
    name: 'dfs-console',
    productName: PRODUCT_NAME,
    version,
    description: '视频生产工作台',
    homepage: HOMEPAGE,
    author: PRODUCT_NAME,
    desktopName: 'dfs-console.desktop',
    main: 'shell/main.cjs',
    dfs: updateFeed ? { edition, updateFeed, updateKeys } : { edition },
  }
}

const REMOTION_IMPORT = /(?:from\s*|import\s*\(\s*|require\s*\(\s*)["'](?:remotion|@remotion\/[^"']+)["']/

function walk(dir: string, visit: (path: string, isDir: boolean) => boolean) {
  let entries: import('node:fs').Dirent[]
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    const path = join(dir, entry.name)
    const isDir = entry.isDirectory()
    if (visit(path, isDir) && isDir) walk(path, visit)
  }
}

export function remotionLeftovers(serverDir: string) {
  const found: string[] = []
  walk(serverDir, (path, isDir) => {
    const name = relative(serverDir, path)
    const base = name.split('/').at(-1) ?? ''
    if (isDir && (base === 'remotion' || base === '@remotion') && name.split('/').at(-2) === 'node_modules') {
      found.push(`依赖包：${name}`)
      return false
    }
    if (isDir) return true
    if (name.includes('node_modules')) return false
    if (name.startsWith('packages/plugin-server/') && base === 'engine-scaffold.ts') found.push(`脚手架源码：${name}`)
    if (/\/dist-server\/.*\.js$/.test(name) || /^console\/dist-release\/server\.js$/.test(name)) {
      const text = readFileSync(path, 'utf8')
      if (
        REMOTION_IMPORT.test(text) ||
        /create-video@|["']remotion["'],\s*["']upgrade["']|editor:check-compositions/.test(text)
      )
        found.push(`代码引用：${name}`)
    }
    return false
  })
  return found
}

export function pnpmLeftovers(nodeModules: string) {
  const found: string[] = [join(nodeModules, '.modules.yaml')]
  walk(nodeModules, (path, isDir) => {
    if (!isDir) return false
    const parts = relative(nodeModules, path).split(sep)
    if (parts.at(-1) === '.bin' && parts.at(-2) === 'node_modules') {
      found.push(path)
      return false
    }
    return true
  })
  return found
}

export function buildMachinePaths(repoDir: string, home = homedir()) {
  const paths = new Set<string>()
  for (const dir of [home, repoDir]) {
    const trimmed = dir.replace(/\/+$/, '')
    if (trimmed.split('/').filter(Boolean).length < 2) continue
    paths.add(`${trimmed}/`)
    try {
      paths.add(`${realpathSync(trimmed)}/`)
    } catch {}
  }
  return [...paths]
}

export function filesMentioning(dir: string, needles: string[]) {
  const patterns = needles.map((needle) => Buffer.from(needle))
  const found: string[] = []
  walk(dir, (path, isDir) => {
    if (isDir) return true
    let bytes: Buffer
    try {
      bytes = readFileSync(path)
    } catch {
      return false
    }
    if (patterns.some((pattern) => bytes.includes(pattern))) found.push(relative(dir, path))
    return false
  })
  return found
}

export function packageFileOf(file: string) {
  const parts = file.split(/[\\/]/)
  const at = parts.lastIndexOf('node_modules')
  if (at < 0) return null
  const scoped = parts[at + 1]?.startsWith('@')
  const nameParts = parts.slice(at + 1, at + (scoped ? 3 : 2))
  const inside = parts.slice(at + 1 + nameParts.length)
  if (!nameParts.length || !inside.length) return null
  return {
    name: nameParts.join('/'),
    packageDir: parts.slice(0, at + 1 + nameParts.length).join(sep),
    path: inside.join('/'),
  }
}

function missing(error: unknown) {
  const code = (error as NodeJS.ErrnoException).code
  return code === 'ENOENT' || code === 'ENOTDIR'
}

function versionOf(packageDir: string) {
  let text: string
  try {
    text = readFileSync(join(packageDir, 'package.json'), 'utf8')
  } catch (error) {
    if (missing(error)) return null
    throw error
  }
  const version = JSON.parse(text).version
  return typeof version === 'string' ? version : null
}

export function upstreamCopyOf(file: string, pnpmDir: string) {
  const found = packageFileOf(file)
  if (!found) return null
  const version = versionOf(found.packageDir)
  if (!version) return null
  const prefix = `${found.name.replace('/', '+')}@${version}`
  let entries: string[]
  try {
    entries = readdirSync(pnpmDir)
  } catch (error) {
    if (missing(error)) return null
    throw error
  }
  const bytes = readFileSync(file)
  for (const entry of entries) {
    if (entry !== prefix && !entry.startsWith(`${prefix}_`)) continue
    const installed = join(pnpmDir, entry, 'node_modules', ...found.name.split('/'))
    if (versionOf(installed) !== version) continue
    const original = join(installed, ...found.path.split('/'))
    if (existsSync(original) && readFileSync(original).equals(bytes)) return original
  }
  return null
}

export function splitUpstream(dir: string, files: string[], pnpmDir: string) {
  const leaks: string[] = []
  const upstream: string[] = []
  for (const file of files) (upstreamCopyOf(join(dir, file), pnpmDir) ? upstream : leaks).push(file)
  return { leaks, upstream }
}

export function stagedFileOf(file: string, stageDir: string) {
  const parts = file.split(/[\\/]/)
  for (let at = parts.length - 2; at >= 0; at--) {
    if (parts[at].toLowerCase() === 'resources' && parts[at + 1] === 'server')
      return join(stageDir, 'server', ...parts.slice(at + 2))
  }
  return null
}

export function splitPackagedUpstream(dir: string, files: string[], stageDir: string, pnpmDir: string) {
  const leaks: string[] = []
  const upstream: string[] = []
  for (const file of files) {
    const staged = stagedFileOf(join(dir, file), stageDir)
    const pristine = staged !== null && existsSync(staged) && upstreamCopyOf(staged, pnpmDir) !== null
    ;(pristine ? upstream : leaks).push(file)
  }
  return { leaks, upstream }
}

const NODE_PLATFORMS: Record<string, string> = { linux: 'linux', mac: 'darwin', windows: 'win32' }

export function supportedArchitectures(platform: string, arch: string) {
  const os = NODE_PLATFORMS[platform]
  if (!os) throw new Error(`不支持的平台：${platform}（linux、mac 或 windows）`)
  if (arch !== 'x64' && arch !== 'arm64') throw new Error(`不支持的架构：${arch}（x64 或 arm64）`)
  if (platform === 'windows' && arch !== 'x64') throw new Error(`Windows 只出 x64：${arch}`)
  return {
    os: [os],
    cpu: [arch],
    libc: platform === 'linux' ? ['glibc'] : [],
  }
}

export function hostPlatform(platform: NodeJS.Platform = process.platform) {
  return Object.entries(NODE_PLATFORMS).find(([, os]) => os === platform)?.[0] ?? platform
}

export function installArgs(target: string, host = hostPlatform()) {
  const args = ['install', '--prod', '--config.node-linker=hoisted', '--prefer-offline', '--no-frozen-lockfile']
  if (target !== host) args.push('--ignore-scripts')
  return [...args, '--reporter=append-only']
}

export const UNUSED_PACKAGES = [/^@anthropic-ai\/claude-agent-sdk-/]

export function unusedPackages(nodeModules: string) {
  const found: string[] = []
  for (const scope of readdirSync(nodeModules)) {
    const names = scope.startsWith('@')
      ? readdirSync(join(nodeModules, scope)).map((name) => `${scope}/${name}`)
      : [scope]
    for (const name of names) if (UNUSED_PACKAGES.some((pattern) => pattern.test(name))) found.push(name)
  }
  return found
}

const CONSOLE_RUNTIME = ['package.json', 'THIRD_PARTY_NOTICES.md', 'web', 'web/index.html']

export function thirdPartyListOf(edition: Edition) {
  return edition === 'release' ? 'console/dist-release/web/third-party.json' : 'console/dist/third-party.json'
}

export function consoleRuntimeFile(edition: Edition) {
  const dists = edition === 'release' ? ['dist-release'] : ['dist', 'dist-personal']
  return (path: string) => {
    const top = path.split('/')[0] ?? ''
    return dists.includes(top) || CONSOLE_RUNTIME.includes(path)
  }
}

const PLUGIN_SOURCES = new Set(['server', 'web', 'shared', 'scripts', 'dist-server', 'components.json'])

export function pluginRuntimeFile(path: string) {
  const top = path.split('/')[0] ?? ''
  return (
    !PLUGIN_SOURCES.has(top) && !/^(tsconfig\..*json|tsconfig\.json|vite\.config\.ts|vitest\.config\.ts)$/.test(top)
  )
}

const LICENSE_FILE = /^(licen[cs]e|notice|copying|authors|patents|third[-_]party)/i
const PRUNED_DIRS = new Set(['test', 'tests', '__tests__', '.github'])
const PRUNED_FILE =
  /(\.map|\.d\.[cm]?ts|\.[cm]?ts|\.tsx|\.md|\.markdown)$|^\.(eslintrc|eslintignore|nycrc|editorconfig|npmignore|prettierrc|travis\.yml|gitattributes|jshintrc)/i

export function prunableFile(file: string) {
  const found = packageFileOf(file)
  if (!found) return false
  const parts = found.path.split('/')
  const base = parts.at(-1) ?? ''
  if (LICENSE_FILE.test(base) || base === 'package.json') return false
  return parts.slice(0, -1).some((part) => PRUNED_DIRS.has(part)) || PRUNED_FILE.test(base)
}

export function pruneNodeModules(dir: string) {
  let files = 0
  let bytes = 0
  walk(dir, (path, isDir) => {
    if (isDir) return true
    if (!prunableFile(relative(dir, path))) return false
    bytes += statSync(path).size
    rmSync(path)
    files += 1
    return false
  })
  return { files, bytes }
}

const TYPE_CONDITIONS = /^(types|typings|source|@.+)$/

function exportTargets(value: unknown, key = ''): string[] {
  if (TYPE_CONDITIONS.test(key)) return []
  if (typeof value === 'string') return value.includes('*') || /\.d\.[cm]?ts$/.test(value) ? [] : [value]
  if (Array.isArray(value)) return value.flatMap((item) => exportTargets(item))
  if (value && typeof value === 'object')
    return Object.entries(value).flatMap(([name, item]) => exportTargets(item, name))
  return []
}

export function entryFiles(manifest: Record<string, unknown>) {
  const targets = [manifest.main, manifest.module].filter((value) => typeof value === 'string') as string[]
  if (typeof manifest.bin === 'string') targets.push(manifest.bin)
  else if (manifest.bin && typeof manifest.bin === 'object')
    targets.push(...Object.values(manifest.bin).filter((value) => typeof value === 'string'))
  targets.push(...exportTargets(manifest.exports))
  return [...new Set(targets)]
}

function resolvesTo(packageDir: string, target: string) {
  const path = join(packageDir, target)
  return [path, `${path}.js`, `${path}.json`, join(path, 'index.js')].some(
    (candidate) => existsSync(candidate) && (candidate !== path || !statSync(candidate).isDirectory()),
  )
}

export function packageEntries(dir: string) {
  const entries = new Map<string, string[]>()
  walk(dir, (path, isDir) => {
    if (isDir || !path.endsWith(`${sep}package.json`)) return isDir
    const found = packageFileOf(relative(dir, path))
    if (found?.path !== 'package.json') return false
    const packageDir = join(dir, found.packageDir)
    let manifest: Record<string, unknown>
    try {
      manifest = JSON.parse(readFileSync(path, 'utf8'))
    } catch {
      return false
    }
    const present = entryFiles(manifest).filter((target) => resolvesTo(packageDir, target))
    if (present.length) entries.set(packageDir, present)
    return false
  })
  return entries
}

export function missingEntries(entries: Map<string, string[]>) {
  const missing: string[] = []
  for (const [packageDir, targets] of entries)
    for (const target of targets) if (!resolvesTo(packageDir, target)) missing.push(join(packageDir, target))
  return missing
}
