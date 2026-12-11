import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { Arch, build, type Configuration, Platform } from 'electron-builder'
import { EDITIONS, type Edition } from '../src/launch.ts'
import { builderConfig, TARGET_PLATFORMS, type TargetPlatform } from './builder-config.ts'
import { buildMachinePaths, filesMentioning, splitPackagedUpstream, stageDirOf } from './stage-plan.ts'

const desktopDir = new URL('../', import.meta.url).pathname

const { values } = parseArgs({
  options: {
    edition: { type: 'string', default: 'personal' },
    platform: { type: 'string', default: process.platform === 'darwin' ? 'mac' : 'linux' },
    arch: { type: 'string', default: process.arch === 'arm64' ? 'arm64' : 'x64' },
  },
})
const edition = values.edition as Edition
if (!EDITIONS.includes(edition)) throw new Error(`没有这个版本：${values.edition}（personal 或 release）`)
const platform = values.platform as TargetPlatform
if (!TARGET_PLATFORMS.includes(platform)) throw new Error(`不支持的平台：${values.platform}（linux、mac 或 windows）`)
const arch = values.arch === 'arm64' ? Arch.arm64 : Arch.x64

const stageDir = stageDirOf(desktopDir, edition)
if (!existsSync(join(stageDir, 'app', 'package.json'))) {
  throw new Error(`没有暂存目录 ${stageDir}：先运行 pnpm stage --edition ${edition}`)
}

const config: Configuration = builderConfig({ desktopDir, stageDir, edition, platform })
const artifacts = await build({
  targets: { linux: Platform.LINUX, mac: Platform.MAC, windows: Platform.WINDOWS }[platform].createTarget(null, arch),
  config,
  publish: 'never',
})
for (const artifact of artifacts) console.log(artifact)

const outDir = config.directories?.output ?? ''
const needles = buildMachinePaths(join(desktopDir, '..'))
const pnpmDir = join(desktopDir, '..', 'node_modules', '.pnpm')
const checked = readdirSync(outDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => {
    const dir = join(outDir, entry.name)
    const { leaks, upstream } = splitPackagedUpstream(dir, filesMentioning(dir, needles), stageDir, pnpmDir)
    return {
      leaks: leaks.map((file) => `${entry.name}/${file}`),
      upstream: upstream.map((file) => `${entry.name}/${file}`),
    }
  })
const upstream = checked.flatMap((entry) => entry.upstream)
const leaks = checked.flatMap((entry) => entry.leaks)
if (upstream.length)
  console.log(
    `第三方原样带的，跳过（暂存目录里的那份和仓库装的同一个包、同一个版本的文件逐字节相同）：\n${upstream.join('\n')}`,
  )
if (leaks.length) {
  console.error(`安装包里有本机的路径（${needles.join('、')}）：\n${leaks.join('\n')}`)
  process.exit(1)
}
