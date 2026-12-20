import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join, relative, sep } from 'node:path'
import type { Edition } from '../src/launch.ts'
import { bundlePlugin, commandEntry, compiledCommand } from './bundle-plugin.ts'
import { missingServiceEntries } from './server-package-plan.ts'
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
  stagedDependencies,
  supportedArchitectures,
  thirdPartyListOf,
  unusedPackages,
} from './stage-plan.ts'

export function run(repoDir: string, command: string, args: string[], cwd: string) {
  console.log(`$ ${command} ${args.join(' ')}（${relative(repoDir, cwd) || '.'}）`)
  execFileSync(command, args, { cwd, stdio: 'inherit' })
}

export function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(file, 'utf8')) as T
}

export function writeJson(file: string, value: unknown) {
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

export function pluginIdsOf(repoDir: string) {
  return readdirSync(join(repoDir, 'plugins')).filter((id) => existsSync(join(repoDir, 'plugins', id, 'manifest.json')))
}

export function buildConsoleAndPlugins(repoDir: string, edition: Edition | 'main') {
  const release = edition === 'release'
  run(repoDir, 'pnpm', ['--filter', '@dfs/console', `build:${edition}`], repoDir)
  for (const id of pluginIdsOf(repoDir)) {
    const pkg = readJson<{ name: string; scripts?: Record<string, string> }>(
      join(repoDir, 'plugins', id, 'package.json'),
    )
    const script = release && pkg.scripts?.['build:release'] ? 'build:release' : 'build'
    run(repoDir, 'pnpm', ['--filter', pkg.name, script], repoDir)
  }
}

export function stageEditorPreview(source: string, target: string, edition: Edition) {
  const preview = join(target, 'dist/remotion')
  if (edition === 'release') {
    if (existsSync(preview)) throw new Error('发布版里还有 Remotion 预览，请重新构建')
    return
  }
  if (!existsSync(join(preview, 'index.html'))) throw new Error('缺少 Remotion 预览，请重新构建')
  for (const file of [
    'web/index.html',
    'web/src/pick/jsx-dev-runtime.ts',
    'web/src/pick/sources.ts',
    'web/src/remotion/check-compositions.tsx',
    'web/src/remotion/composition-registry.tsx',
    'web/src/remotion/internals.ts',
    'web/sw/main.ts',
    'web/sw/serve.ts',
    'shared/local-cache.ts',
  ])
    cpSync(join(source, file), join(target, file))
}

interface StageOptions {
  repoDir: string
  serverDir: string
  edition: Edition
  platform: string
  arch: string
  version: string
  electronVersion: string | null
}

export async function stageServerDir(options: StageOptions) {
  const { repoDir, serverDir, edition } = options
  const release = edition === 'release'
  const define = { __DFS_RELEASE__: JSON.stringify(release) }
  const pluginIds = pluginIdsOf(repoDir)
  mkdirSync(serverDir, { recursive: true })

  copyProject(join(repoDir, 'console'), join(serverDir, 'console'), consoleRuntimeFile(edition))
  const missing = missingServiceEntries(serverDir, edition)
  if (missing.length) throw new Error(`工作台缺少有效的入口文件 ${missing.join('、')}，请重新构建`)
  for (const name of ['contracts', 'ui', 'plugin-server', 'updater']) {
    copyProject(
      join(repoDir, 'packages', name),
      join(serverDir, 'packages', name),
      (file) => name !== 'plugin-server' || basename(file) !== 'engine-scaffold.ts',
    )
  }

  for (const id of pluginIds) {
    const source = join(repoDir, 'plugins', id)
    const target = join(serverDir, 'plugins', id)
    copyProject(source, target, pluginRuntimeFile)
    if (id === 'editor') stageEditorPreview(source, target, edition)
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

  stageRuntimeDependencies(options)
}

export function stageRuntimeDependencies(options: StageOptions & { development?: boolean }) {
  const { repoDir, serverDir, edition } = options
  const release = edition === 'release'
  const pluginIds = pluginIdsOf(repoDir)
  for (const dir of [
    'console',
    ...pluginIds.map((id) => `plugins/${id}`),
    'packages/contracts',
    'packages/ui',
    'packages/plugin-server',
    'packages/updater',
  ]) {
    const file = join(serverDir, dir, 'package.json')
    mkdirSync(join(serverDir, dir), { recursive: true })
    writeJson(file, stagedDependencies(readJson(join(repoDir, dir, 'package.json')), edition))
  }

  const rootManifest = readJson<Record<string, unknown>>(join(repoDir, 'package.json'))
  writeJson(join(serverDir, 'package.json'), {
    name: rootManifest.name,
    version: options.version,
    private: true,
    type: 'module',
    packageManager: rootManifest.packageManager,
    pnpm: { supportedArchitectures: supportedArchitectures(options.platform, options.arch) },
  })
  writeFileSync(join(serverDir, 'pnpm-workspace.yaml'), 'packages:\n  - console\n  - plugins/*\n  - packages/*\n')
  cpSync(join(repoDir, 'pnpm-lock.yaml'), join(serverDir, 'pnpm-lock.yaml'))
  const args = installArgs(options.platform)
  if (options.development) args.push('--config.package-import-method=copy', '--ignore-scripts')
  run(repoDir, 'pnpm', args, serverDir)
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
  if (brokenEntries.length)
    throw new Error(`删掉了包的入口文件：\n${brokenEntries.map((file) => relative(serverDir, file)).join('\n')}`)

  mkdirSync(join(serverDir, thirdPartyListOf(edition), '..'), { recursive: true })
  run(
    repoDir,
    'node',
    [
      join(repoDir, 'console', 'scripts', 'third-party.ts'),
      '--installed',
      join(serverDir, 'node_modules'),
      '--out',
      join(serverDir, thirdPartyListOf(edition)),
      '--version',
      options.version,
      ...(options.electronVersion ? ['--electron', options.electronVersion] : []),
      ...(release ? ['--release'] : []),
    ],
    repoDir,
  )
}

export function checkStaged(repoDir: string, stageDir: string, serverDir: string, edition: Edition) {
  if (edition === 'release') {
    const leftovers = remotionLeftovers(serverDir)
    if (leftovers.length) throw new Error(`发布版里还有 Remotion：\n${leftovers.join('\n')}`)
  }
  const { leaks, upstream } = splitUpstream(
    stageDir,
    filesMentioning(stageDir, buildMachinePaths(repoDir)),
    join(repoDir, 'node_modules', '.pnpm'),
  )
  if (upstream.length)
    console.log(`第三方原样带的，跳过（和仓库装的同一个包、同一个版本的文件逐字节相同）：\n${upstream.join('\n')}`)
  if (leaks.length) throw new Error(`暂存目录里有本机的路径：\n${leaks.join('\n')}`)
}
