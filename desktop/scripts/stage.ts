import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join, relative, sep } from 'node:path'
import { parseArgs } from 'node:util'
import { localized } from '@dfs/contracts'
import { EDITION_NAMES, EDITIONS, type Edition, serverEntry } from '../src/launch.ts'
import { bundlePlugin, commandEntry, compiledCommand } from './bundle-plugin.ts'
import {
  buildMachinePaths,
  consoleRuntimeFile,
  filesMentioning,
  installArgs,
  missingEntries,
  packageEntries,
  pluginRuntimeFile,
  pnpmLeftovers,
  pruneNodeModules,
  remotionLeftovers,
  splitUpstream,
  stageAppManifest,
  stageDirOf,
  stagedDependencies,
  supportedArchitectures,
  thirdPartyListOf,
  unusedPackages,
} from './stage-plan.ts'

const repoDir = new URL('../../', import.meta.url).pathname
const desktopDir = join(repoDir, 'desktop')

const { values } = parseArgs({
  options: {
    edition: { type: 'string', default: 'personal' },
    platform: { type: 'string', default: process.platform === 'darwin' ? 'mac' : 'linux' },
    arch: { type: 'string', default: process.arch === 'arm64' ? 'arm64' : 'x64' },
    'skip-build': { type: 'boolean', default: false },
    version: { type: 'string' },
    'update-feed': { type: 'string' },
  },
})
const edition = values.edition as Edition
if (!EDITIONS.includes(edition)) throw new Error(`没有这个版本：${values.edition}（personal 或 release）`)
const release = edition === 'release'
const define = { __DFS_RELEASE__: JSON.stringify(release) }
const appManifest = stageAppManifest(readJson(join(desktopDir, 'package.json')), edition, {
  ...(values.version ? { version: values.version.replace(/^v/, '') } : {}),
  ...(values['update-feed'] ? { updateFeed: values['update-feed'] } : {}),
})

function run(command: string, args: string[], cwd: string) {
  console.log(`$ ${command} ${args.join(' ')}（${relative(repoDir, cwd) || '.'}）`)
  execFileSync(command, args, { cwd, stdio: 'inherit' })
}

function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(file, 'utf8')) as T
}

function writeJson(file: string, value: unknown) {
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
}

function copyProject(from: string, to: string, keep: (path: string) => boolean) {
  cpSync(from, to, {
    recursive: true,
    filter: (source) => {
      const path = relative(from, source).split(sep).join('/')
      if (!path) return true
      const name = basename(source)
      if (name === 'node_modules' || name.endsWith('.tsbuildinfo') || /\.test\.tsx?$/.test(name)) return false
      return keep(path)
    },
  })
}

const pluginIds = readdirSync(join(repoDir, 'plugins')).filter((id) =>
  existsSync(join(repoDir, 'plugins', id, 'manifest.json')),
)

if (!values['skip-build']) {
  run('pnpm', ['--filter', '@dfs/console', release ? 'build:release' : 'build:personal'], repoDir)
  for (const id of pluginIds) {
    const pkg = readJson<{ name: string; scripts?: Record<string, string> }>(
      join(repoDir, 'plugins', id, 'package.json'),
    )
    const script = release && pkg.scripts?.['build:release'] ? 'build:release' : 'build'
    run('pnpm', ['--filter', pkg.name, script], repoDir)
  }
  run('pnpm', ['--filter', '@dfs/desktop', 'build'], repoDir)
}

const stageDir = stageDirOf(desktopDir, edition)
const serverDir = join(stageDir, 'server')
const appDir = join(stageDir, 'app')
rmSync(stageDir, { recursive: true, force: true })
mkdirSync(serverDir, { recursive: true })

copyProject(join(repoDir, 'console'), join(serverDir, 'console'), consoleRuntimeFile(edition))
if (!existsSync(join(serverDir, serverEntry(edition)))) throw new Error(`没有 ${serverEntry(edition)}，先构建工作台`)
for (const name of ['contracts', 'ui', 'plugin-server']) {
  copyProject(join(repoDir, 'packages', name), join(serverDir, 'packages', name), () => true)
}

for (const id of pluginIds) {
  const source = join(repoDir, 'plugins', id)
  const target = join(serverDir, 'plugins', id)
  copyProject(source, target, pluginRuntimeFile)
  const manifestFile = join(target, 'manifest.json')
  const manifest = readJson<{ command: string[] }>(manifestFile)
  const entry = commandEntry(manifest.command)
  if (entry) {
    const outputs = await bundlePlugin(source, entry, define, target)
    console.log(`插件 ${id}：${outputs.join('、')}`)
    manifest.command = compiledCommand(manifest.command)
    writeJson(manifestFile, manifest)
  }
}

for (const dir of [
  'console',
  ...pluginIds.map((id) => `plugins/${id}`),
  'packages/contracts',
  'packages/ui',
  'packages/plugin-server',
]) {
  const file = join(serverDir, dir, 'package.json')
  writeJson(file, stagedDependencies(readJson(file), edition))
}

const rootManifest = readJson<Record<string, unknown>>(join(repoDir, 'package.json'))
writeJson(join(serverDir, 'package.json'), {
  name: rootManifest.name,
  private: true,
  type: 'module',
  packageManager: rootManifest.packageManager,
  pnpm: { supportedArchitectures: supportedArchitectures(values.platform, values.arch) },
})
writeFileSync(join(serverDir, 'pnpm-workspace.yaml'), 'packages:\n  - console\n  - plugins/*\n  - packages/*\n')
cpSync(join(repoDir, 'pnpm-lock.yaml'), join(serverDir, 'pnpm-lock.yaml'))
run('pnpm', installArgs(values.platform), serverDir)
rmSync(join(serverDir, 'pnpm-lock.yaml'), { force: true })
for (const path of pnpmLeftovers(join(serverDir, 'node_modules'))) rmSync(path, { recursive: true, force: true })
for (const name of unusedPackages(join(serverDir, 'node_modules'))) {
  rmSync(join(serverDir, 'node_modules', name), { recursive: true, force: true })
  console.log(`去掉用不上的包：${name}`)
}
const entries = packageEntries(serverDir)
const pruned = pruneNodeModules(serverDir)
console.log(`去掉运行用不上的文件：${pruned.files} 个，${(pruned.bytes / 1024 / 1024).toFixed(1)} MB`)
const brokenEntries = missingEntries(entries)
if (brokenEntries.length) {
  console.error(`删掉了包的入口文件：\n${brokenEntries.map((file) => relative(serverDir, file)).join('\n')}`)
  process.exit(1)
}

const electronVersion = readJson<{ version: string }>(
  join(desktopDir, 'node_modules', 'electron', 'package.json'),
).version
run(
  'node',
  [
    join(repoDir, 'console', 'scripts', 'third-party.ts'),
    '--installed',
    join(serverDir, 'node_modules'),
    '--out',
    join(serverDir, thirdPartyListOf(edition)),
    '--version',
    appManifest.version,
    '--electron',
    electronVersion,
    ...(release ? ['--release'] : []),
  ],
  repoDir,
)

cpSync(join(desktopDir, 'build', 'shell'), join(appDir, 'shell'), { recursive: true })
for (const icon of ['icon.png', 'tray.png', 'tray@2x.png']) {
  cpSync(join(desktopDir, 'resources', icon), join(appDir, 'resources', icon))
}
writeJson(join(appDir, 'package.json'), appManifest)

if (release) {
  const leftovers = remotionLeftovers(serverDir)
  if (leftovers.length) {
    console.error(`发布版里还有 Remotion：\n${leftovers.join('\n')}`)
    process.exit(1)
  }
}
const { leaks, upstream } = splitUpstream(
  stageDir,
  filesMentioning(stageDir, buildMachinePaths(repoDir)),
  join(repoDir, 'node_modules', '.pnpm'),
)
if (upstream.length)
  console.log(`第三方原样带的，跳过（和仓库装的同一个包、同一个版本的文件逐字节相同）：\n${upstream.join('\n')}`)
if (leaks.length) {
  console.error(`暂存目录里有本机的路径：\n${leaks.join('\n')}`)
  process.exit(1)
}
console.log(`${localized(EDITION_NAMES[edition])}的暂存目录：${relative(repoDir, stageDir)}`)
