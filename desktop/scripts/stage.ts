import { cpSync, readFileSync, rmSync } from 'node:fs'
import { join, relative } from 'node:path'
import { parseArgs } from 'node:util'
import { localized } from '@dfs/contracts'
import { EDITION_NAMES, EDITIONS, type Edition } from '../src/launch.ts'
import { stageAppManifest, stageDirOf } from './stage-plan.ts'
import { buildConsoleAndPlugins, checkStaged, readJson, run, stageServerDir, writeJson } from './stage-server-dir.ts'

const repoDir = new URL('../../', import.meta.url).pathname
const desktopDir = join(repoDir, 'desktop')

const { values } = parseArgs({
  options: {
    edition: { type: 'string', default: 'personal' },
    platform: { type: 'string', default: process.platform === 'darwin' ? 'mac' : 'linux' },
    arch: { type: 'string', default: process.arch === 'arm64' ? 'arm64' : 'x64' },
    main: { type: 'boolean', default: false },
    'skip-build': { type: 'boolean', default: false },
    version: { type: 'string' },
    'update-feed': { type: 'string' },
    'update-key': { type: 'string' },
  },
})
const edition = values.edition as Edition
if (!EDITIONS.includes(edition)) throw new Error(`没有这个版本：${values.edition}（personal 或 release）`)
if (values.main && (edition !== 'personal' || values['skip-build'] || values.platform === 'windows'))
  throw new Error('--main 只用于完整构建 Linux 或 Mac 自用桌面包')
const appManifest = stageAppManifest(readJson(join(desktopDir, 'package.json')), edition, {
  ...(values.version ? { version: values.version.replace(/^v/, '') } : {}),
  ...(values['update-feed'] ? { updateFeed: values['update-feed'] } : {}),
  updateKeys: values['update-key']
    ? [readFileSync(values['update-key'], 'utf8').trim()]
    : readJson<{ keys: { publicKey: string }[] }>(join(desktopDir, 'update-keys.json')).keys.map(
        (key) => key.publicKey,
      ),
})

if (!values['skip-build']) {
  buildConsoleAndPlugins(repoDir, values.main ? 'main' : edition)
  run(repoDir, 'pnpm', ['--filter', '@dfs/desktop', 'build'], repoDir)
}

const stageDir = stageDirOf(desktopDir, edition)
const serverDir = join(stageDir, 'server')
const appDir = join(stageDir, 'app')
rmSync(stageDir, { recursive: true, force: true })

const electronVersion = readJson<{ version: string }>(
  join(desktopDir, 'node_modules', 'electron', 'package.json'),
).version
await stageServerDir({
  repoDir,
  serverDir,
  edition,
  platform: values.platform,
  arch: values.arch,
  version: appManifest.version,
  electronVersion,
})

cpSync(join(desktopDir, 'build', 'shell'), join(appDir, 'shell'), { recursive: true })
for (const icon of ['icon.png', 'tray.png', 'tray@2x.png', 'trayTemplate.png', 'trayTemplate@2x.png']) {
  cpSync(join(desktopDir, 'resources', icon), join(appDir, 'resources', icon))
}
writeJson(join(appDir, 'package.json'), appManifest)

checkStaged(repoDir, stageDir, serverDir, edition)
console.log(`${localized(EDITION_NAMES[edition])}的暂存目录：${relative(repoDir, stageDir)}`)
