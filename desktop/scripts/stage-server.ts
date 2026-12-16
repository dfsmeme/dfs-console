import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  cpSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join, relative } from 'node:path'
import { parseArgs } from 'node:util'
import { fingerprintOf } from '@dfs/updater/envelope'
import { PACKAGE_KEYS_FILE } from './server-channel.ts'
import {
  nodeDistName,
  parseShasums,
  serverBuildId,
  serverPackageName,
  serverVersionInfo,
  WRAPPER_SCRIPT,
} from './server-package-plan.ts'
import { buildConsoleAndPlugins, checkStaged, readJson, run, stageServerDir, writeJson } from './stage-server-dir.ts'

const repoDir = new URL('../../', import.meta.url).pathname
const desktopDir = join(repoDir, 'desktop')

const { values } = parseArgs({
  options: {
    'skip-build': { type: 'boolean', default: false },
    version: { type: 'string' },
    node: { type: 'string', default: process.version },
    out: { type: 'string', default: join(desktopDir, 'build') },
    'server-key': { type: 'string' },
  },
})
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
  const keysFile = join(desktopDir, 'server-keys.json')
  const file = existsSync(keysFile)
    ? readJson<{ keys: { publicKey: string; fingerprint: string }[] }>(keysFile)
    : { keys: [] }
  if (!file.keys.length) console.log('desktop/server-keys.json 里没有自用公钥：装上的服务包不查自用通道')
  return { keys: file.keys.map((key) => ({ publicKey: key.publicKey, fingerprint: fingerprintOf(key.publicKey) })) }
}

async function sha256(file: string) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

async function download(url: string, file: string) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`下载失败 ${response.status}：${url}`)
  writeFileSync(file, Buffer.from(await response.arrayBuffer()))
}

async function nodeRuntime(target: string) {
  const dist = nodeDistName(nodeVersion)
  const cacheDir = join(desktopDir, 'build', 'cache', `node-${nodeVersion}`)
  const archive = join(cacheDir, `${dist}.tar.xz`)
  const base = `https://nodejs.org/dist/${nodeVersion}`
  mkdirSync(cacheDir, { recursive: true })
  const sums = join(cacheDir, 'SHASUMS256.txt')
  if (!existsSync(sums)) await download(`${base}/SHASUMS256.txt`, sums)
  const expected = parseShasums(readFileSync(sums, 'utf8')).get(`${dist}.tar.xz`)
  if (!expected) throw new Error(`SHASUMS256.txt 里没有 ${dist}.tar.xz`)
  if (!existsSync(archive) || (await sha256(archive)) !== expected) {
    console.log(`下载 Node：${base}/${dist}.tar.xz`)
    await download(`${base}/${dist}.tar.xz`, archive)
  }
  const actual = await sha256(archive)
  if (actual !== expected) {
    rmSync(archive, { force: true })
    throw new Error(`Node 的压缩包校验不对：${actual}，应为 ${expected}`)
  }
  const unpack = join(cacheDir, 'unpack')
  rmSync(unpack, { recursive: true, force: true })
  mkdirSync(unpack)
  run(repoDir, 'tar', ['-xJf', archive, '-C', unpack, `${dist}/bin/node`, `${dist}/LICENSE`], repoDir)
  mkdirSync(join(target, 'bin'), { recursive: true })
  cpSync(join(unpack, dist, 'bin', 'node'), join(target, 'bin', 'node'))
  cpSync(join(unpack, dist, 'LICENSE'), join(target, 'LICENSE'))
  rmSync(unpack, { recursive: true, force: true })
}

if (!values['skip-build']) buildConsoleAndPlugins(repoDir, 'personal')

const stageRoot = join(desktopDir, 'build', 'stage-server')
const packageDir = join(stageRoot, name)
const appDir = join(packageDir, 'app')
rmSync(stageRoot, { recursive: true, force: true })
await stageServerDir({
  repoDir,
  serverDir: appDir,
  edition: 'personal',
  platform: 'linux',
  arch: 'x64',
  version,
  electronVersion: null,
})
if (!existsSync(join(appDir, 'console', 'dist-personal', 'service.js')))
  throw new Error('没有 console/dist-personal/service.js，先构建工作台（pnpm --filter @dfs/console build:personal）')
await nodeRuntime(join(packageDir, 'node'))
mkdirSync(join(packageDir, 'bin'))
writeFileSync(join(packageDir, 'bin', 'dfs-console'), WRAPPER_SCRIPT)
chmodSync(join(packageDir, 'bin', 'dfs-console'), 0o755)
writeJson(join(packageDir, 'version.json'), serverVersionInfo({ version, build, commit, builtAt, node: nodeVersion }))
writeJson(join(packageDir, PACKAGE_KEYS_FILE), serverKeys(values['server-key']))
checkStaged(repoDir, stageRoot, appDir, 'personal')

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
