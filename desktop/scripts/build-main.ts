import { copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'esbuild'

const desktopDir = join(import.meta.dirname, '..')
const devShell = process.argv.includes('--dev-shell')
const shared = {
  define: { 'process.env.DFS_BUILD_DEV_SHELL': JSON.stringify(devShell ? '1' : '0') },
  absWorkingDir: desktopDir,
  bundle: true,
  minifySyntax: true,
  legalComments: 'none',
  logLevel: 'warning',
} as const

await build({
  ...shared,
  entryPoints: ['src/main.ts'],
  outfile: 'build/shell/main.cjs',
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  external: ['electron'],
})
await build({
  ...shared,
  entryPoints: ['src/client/preload.ts'],
  outfile: 'build/shell/preload.cjs',
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  external: ['electron'],
})
await build({
  ...shared,
  entryPoints: ['src/client/upload-preload.ts'],
  outfile: 'build/shell/upload-preload.cjs',
  platform: 'browser',
  format: 'cjs',
  target: 'chrome140',
  external: ['electron'],
})
await build({
  ...shared,
  entryPoints: ['src/host-preload.ts'],
  outfile: 'build/shell/host-preload.cjs',
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  external: ['electron'],
})
await build({
  ...shared,
  entryPoints: ['src/host-path-preload.ts'],
  outfile: 'build/shell/host-path-preload.cjs',
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  external: ['electron'],
})
await build({
  ...shared,
  entryPoints: ['src/ui/app.ts'],
  outfile: 'build/shell/ui/app.js',
  platform: 'browser',
  format: 'iife',
  target: 'chrome140',
})
for (const file of ['index.html', 'app.css'])
  copyFileSync(join(desktopDir, 'src/ui', file), join(desktopDir, 'build/shell/ui', file))
console.log('桌面程序的主进程、客户端页面：build/shell/')
