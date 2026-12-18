import { execFileSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { parseArgs } from 'node:util'
import { fingerprintOf } from '@dfs/updater/envelope'
import { packMacServer } from './mac-server-package.ts'
import { nodeCacheDir, sha256, verifiedNodeArchive } from './node-dist.ts'
import { PACKAGE_KEYS_FILE } from './server-channel.ts'
import {
  checkPlatformEdition,
  nodeDistName,
  type ServerEdition,
  type ServerPlatform,
  serverArch,
  serverBuildId,
  serverPackageName,
  serverVersionInfo,
  stagePlatformOf,
  wrapperScript,
} from './server-package-plan.ts'
import { buildConsoleAndPlugins, checkStaged, readJson, run, stageServerDir, writeJson } from './stage-server-dir.ts'
import { packWindowsServer, windowsNodeRuntime } from './windows-server-package.ts'

const repoDir = new URL('../../', import.meta.url).pathname
const desktopDir = join(repoDir, 'desktop')

const { values } = parseArgs({
  options: {
    'skip-build': { type: 'boolean', default: false },
    version: { type: 'string' },
    node: { type: 'string', default: process.version },
    out: { type: 'string', default: join(desktopDir, 'build') },
    'server-key': { type: 'string' },
    edition: { type: 'string', default: 'personal' },
    platform: { type: 'string', default: 'linux' },
    rcodesign: { type: 'string' },
  },
})
if (values.edition !== 'personal' && values.edition !== 'release')
  throw new Error(`--edition 只能是 personal 或 release：${values.edition}`)
const edition: ServerEdition = values.edition
const platformArg = values.platform
checkPlatformEdition(platformArg, edition)
const platform: ServerPlatform = platformArg
if (process.platform !== 'linux' || process.arch !== 'x64') throw new Error('服务包现在只在 Linux x64 上打')
const version = (values.version ?? readJson<{ version: string }>(join(desktopDir, 'package.json')).version).replace(
  /^v/,
  '',
)
const nodeVersion = values.node.startsWith('v') ? values.node : `v${values.node}`
if (!nodeVersion.startsWith('v24.')) throw new Error(`服务包要带 Node 24：${nodeVersion}（用 --node 指定）`)

function git(args: string[]) {
  return execFileSync('git', args, { cwd: repoDir, encoding: 'utf8' }).trim()
}

const commit = git(['rev-parse', '--short=12', 'HEAD'])
const dirty = git(['status', '--porcelain', '--untracked-files=no']) !== ''
const builtAt = new Date()
const build = serverBuildId(builtAt, commit, dirty)
const name = serverPackageName(version, build)

function serverKeys(override: string | undefined) {
  if (override) {
    const publicKey = readFileSync(override, 'utf8').trim()
    return { keys: [{ publicKey, fingerprint: fingerprintOf(publicKey) }] }
  }
  const keysFile = join(desktopDir, edition === 'release' ? 'update-keys.json' : 'server-keys.json')
  const file = existsSync(keysFile)
    ? readJson<{ keys: { publicKey: string; fingerprint: string }[] }>(keysFile)
    : { keys: [] }
  if (!file.keys.length && edition === 'personal')
    console.log('desktop/server-keys.json 里没有自用公钥：装上的服务包不查自用通道')
  if (!file.keys.length && edition === 'release') throw new Error('desktop/update-keys.json 里没有桌面版的公钥')
  return { keys: file.keys.map((key) => ({ publicKey: key.publicKey, fingerprint: fingerprintOf(key.publicKey) })) }
}

async function nodeRuntime(target: string, from: 'linux' | 'darwin') {
  const dist = nodeDistName(nodeVersion, from)
  const cacheDir = nodeCacheDir(desktopDir, nodeVersion)
  const archive = await verifiedNodeArchive(cacheDir, nodeVersion, `${dist}.tar.xz`)
  const unpack = join(cacheDir, from === 'linux' ? 'unpack' : `unpack-${from}`)
  rmSync(unpack, { recursive: true, force: true })
  mkdirSync(unpack)
  run(repoDir, 'tar', ['-xJf', archive, '-C', unpack, `${dist}/bin/node`, `${dist}/LICENSE`], repoDir)
  mkdirSync(join(target, 'bin'), { recursive: true })
  cpSync(join(unpack, dist, 'bin', 'node'), join(target, 'bin', 'node'))
  cpSync(join(unpack, dist, 'LICENSE'), join(target, 'LICENSE'))
  rmSync(unpack, { recursive: true, force: true })
}

if (!values['skip-build']) buildConsoleAndPlugins(repoDir, edition)

const stageRoot = join(desktopDir, 'build', 'stage-server')
const packageDir = join(stageRoot, name)
const appDir = join(packageDir, 'app')
rmSync(stageRoot, { recursive: true, force: true })
await stageServerDir({
  repoDir,
  serverDir: appDir,
  edition,
  platform: stagePlatformOf(platform),
  arch: serverArch(platform),
  version,
  electronVersion: null,
})
if (platform === 'win32') {
  await windowsNodeRuntime({ repoDir, desktopDir, nodeVersion, target: join(packageDir, 'node') })
} else {
  await nodeRuntime(join(packageDir, 'node'), platform)
  mkdirSync(join(packageDir, 'bin'))
  writeFileSync(join(packageDir, 'bin', 'dfs-console'), wrapperScript(edition))
  chmodSync(join(packageDir, 'bin', 'dfs-console'), 0o755)
}
writeJson(
  join(packageDir, 'version.json'),
  serverVersionInfo({ version, build, commit, builtAt, node: nodeVersion, edition, platform }),
)
const keys = serverKeys(values['server-key'])
writeJson(join(packageDir, PACKAGE_KEYS_FILE), keys)
checkStaged(repoDir, stageRoot, appDir, edition)

if (platform === 'win32') {
  await packWindowsServer({ repoDir, desktopDir, stageRoot, version, build, out: values.out, expectedKeys: keys.keys })
} else if (platform === 'darwin') {
  await packMacServer({
    repoDir,
    desktopDir,
    stageRoot,
    name,
    version,
    build,
    nodeVersion,
    out: values.out,
    rcodesign: values.rcodesign,
    expectedKeys: keys.keys,
  })
} else {
  mkdirSync(values.out, { recursive: true })
  const archive = join(values.out, `${name}-linux-x64.tar.zst`)
  rmSync(archive, { force: true })
  run(
    repoDir,
    'tar',
    ['--zstd', '--owner=0', '--group=0', '--numeric-owner', '-cf', archive, '-C', stageRoot, name],
    repoDir,
  )
  console.log(`服务包：${relative(repoDir, archive)}（sha256 ${await sha256(archive)}）`)
}
