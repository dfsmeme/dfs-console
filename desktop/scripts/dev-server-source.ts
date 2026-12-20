import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { bundlePlugin, commandEntry, compiledCommand } from './bundle-plugin.ts'
import { directory, inside, location, plainFile, sha256 } from './dev-files.ts'
import { foreignNativePackages } from './inspect-windows-installer.ts'
import { dropWorkspaceLinks } from './portable-package.ts'
import { SERVER_TARGETS } from './server-package-plan.ts'
import { checkStaged, pluginIdsOf, readJson, run, stageRuntimeDependencies, writeJson } from './stage-server-dir.ts'

const repo = join(import.meta.dirname, '../..')
type Platform = 'linux' | 'win32'

function dependencies(state: string, platform: Platform) {
  const inputs = [
    'pnpm-lock.yaml',
    'package.json',
    'console/package.json',
    'desktop/package.json',
    ...['plugins', 'packages'].flatMap((folder) =>
      readdirSync(join(repo, folder))
        .map((name) => join(folder, name, 'package.json'))
        .filter((file) => existsSync(join(repo, file))),
    ),
  ]
  const revision = sha256(JSON.stringify(inputs.map((path) => [path, sha256(readFileSync(join(repo, path)))])))
  const cache = join(state, `${platform}-${revision}`)
  if (existsSync(cache)) return directory(join(directory(cache), 'app'))
  const temp = mkdtempSync(join(state, 'dependencies-'))
  try {
    const app = join(temp, 'app')
    stageRuntimeDependencies({
      repoDir: repo,
      serverDir: app,
      edition: 'personal',
      ...SERVER_TARGETS[platform],
      version: readJson<{ version: string }>(join(repo, 'desktop/package.json')).version,
      electronVersion: null,
      development: true,
    })
    dropWorkspaceLinks(temp, platform)
    const { foreign, native } = foreignNativePackages(join(app, 'node_modules'), platform)
    if (foreign.length) throw new Error(`Unexpected native dependencies: ${foreign.join(', ')}`)
    console.log(platform, native)
    renameSync(temp, cache)
    return join(cache, 'app')
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

function buildPage(project: string, dest: string, remotion = false) {
  run(
    repo,
    'pnpm',
    [
      'exec',
      'vite',
      'build',
      '--outDir',
      dest,
      ...(project === 'console' ? ['--mode', 'dfs-development'] : ['--base', './']),
      ...(remotion ? ['--mode', 'remotion'] : []),
    ],
    join(repo, project),
  )
}

async function buildPlugin(id: string, app: string) {
  const project = join('plugins', id)
  const from = join(repo, project)
  const to = join(app, project)
  const files = execFileSync(
    'git',
    ['ls-files', '-z', '--', 'agent', 'skills', 'bench', 'AGENTS.md', 'agent-text.sums.json'],
    { cwd: from, encoding: 'utf8' },
  )
    .split('\0')
    .filter(Boolean)
  for (const path of files) {
    const file = join(from, path)
    plainFile(file)
    mkdirSync(dirname(join(to, path)), { recursive: true })
    cpSync(file, join(to, path))
  }
  const manifest = readJson<{ command: string[] }>(join(from, 'manifest.json'))
  const entry = commandEntry(manifest.command)
  if (!entry) throw new Error(`Expected a compiled plugin: ${id}`)
  await bundlePlugin(from, entry, { __DFS_RELEASE__: 'false' }, to)
  manifest.command = compiledCommand(manifest.command)
  writeJson(join(to, 'manifest.json'), manifest)
  buildPage(project, join(to, 'dist'))
  if (id === 'editor') buildPage(project, join(to, 'dist/remotion'), true)
}

export async function buildDevelopmentServer(
  state: string,
  platform: Platform,
  publish: (dir: string, paths: string[]) => void,
) {
  if (process.platform !== 'linux' || process.arch !== 'x64' || inside(repo, location(state)))
    throw new Error('Build on Linux x64 with private state outside the repository')
  const cached = dependencies(state, platform)
  const temp = mkdtempSync(join(state, 'stage-'))
  const app = join(temp, 'app')
  try {
    cpSync(cached, app, { recursive: true })
    buildPage('console', join(app, 'console/dist'))
    cpSync(join(repo, 'console/web/index.html'), join(app, 'console/web/index.html'))
    cpSync(join(repo, 'packages/ui/src/theme.css'), join(app, 'node_modules/@dfs/ui/theme.css'))
    cpSync(join(cached, 'console/dist/third-party.json'), join(app, 'console/dist/third-party.json'))
    run(
      repo,
      process.execPath,
      ['scripts/bundle-server.ts', '--personal', '--development', join(app, 'console/dist-personal/server.js')],
      join(repo, 'console'),
    )
    for (const id of pluginIdsOf(repo)) await buildPlugin(id, app)
    checkStaged(repo, app, app, 'personal')
    const paths = readdirSync(app, { recursive: true, withFileTypes: true })
      .filter((item) => item.isFile())
      .map((item) => relative(app, join(item.parentPath, item.name)))
      .filter((path) => path !== 'pnpm-workspace.yaml' && !path.startsWith('packages/'))
    publish(app, paths)
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}
