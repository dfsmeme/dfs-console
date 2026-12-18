import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'esbuild'
import { ELECTRON_VERSION } from './builder-config.ts'
import { desktopDir } from './client-ui.ts'
import { CLIENT_FILES } from './dev-files.ts'

const dir = join(desktopDir, 'build/dev-client')
const app = join(dir, 'app')
rmSync(dir, { recursive: true, force: true })
mkdirSync(join(app, 'resources'), { recursive: true })
mkdirSync(join(app, 'ui'))
await build({
  absWorkingDir: desktopDir,
  bundle: true,
  minifySyntax: true,
  legalComments: 'none',
  entryPoints: ['src/development/main.ts'],
  outfile: join(app, 'main.cjs'),
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  external: ['electron'],
})
const hash = createHash('sha256').update(readFileSync(join(app, 'main.cjs')))
for (const file of ['preload.cjs', 'upload-preload.cjs', ...CLIENT_FILES]) {
  copyFileSync(join(desktopDir, 'build/shell', file), join(app, file))
  hash.update(readFileSync(join(app, file)))
}
for (const file of ['icon.png', 'tray.png', 'tray@2x.png']) {
  copyFileSync(join(desktopDir, 'resources', file), join(app, 'resources', file))
}
const pkg = JSON.parse(readFileSync(join(desktopDir, 'package.json'), 'utf8'))
const version = `${pkg.version}-dev.h${hash.digest('hex').slice(0, 12)}`
const manifest = {
  name: 'dfs-console-dev',
  productName: 'DFS Console Dev',
  author: 'DFS Console',
  description: 'DFS Console development client',
  version,
  main: 'main.cjs',
}
writeFileSync(join(app, 'package.json'), JSON.stringify(manifest, null, 2))
const config = {
  appId: 'com.dfs.console.dev',
  productName: manifest.productName,
  electronVersion: ELECTRON_VERSION,
  directories: { app: 'app', output: 'out' },
  npmRebuild: false,
  mac: {
    icon: 'app/resources/icon.png',
    target: 'zip',
    identity: '-',
    hardenedRuntime: false,
    gatekeeperAssess: false,
    extendInfo: {
      NSLocalNetworkUsageDescription: '连接内网里的联调工作台。Connect to development consoles on the local network.',
    },
  },
}
const builder = {
  private: true,
  name: 'dfs-console-dev-builder',
  scripts: {
    'package:mac': `npx --yes electron-builder@${pkg.devDependencies['electron-builder']} --mac zip --publish never`,
  },
  build: config,
}
writeFileSync(join(dir, 'package.json'), JSON.stringify(builder, null, 2))
console.log(`DFS Console Dev ${version} · ${dir}`)
