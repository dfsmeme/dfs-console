import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, type Plugin, transform } from 'esbuild'
import { editionDefine } from './edition.ts'

const mode = process.argv.includes('--main') ? 'main' : process.argv.includes('--personal') ? 'personal' : 'release'
const release = mode === 'release'
const consoleDir = fileURLToPath(new URL('../', import.meta.url))
const development = process.argv.includes('--development')
if (development && mode !== 'personal') throw new Error('联调构建要带 --personal')
const outfile = development
  ? process.argv[process.argv.indexOf('--development') + 1]
  : fileURLToPath(new URL(release ? '../dist-release/server.js' : '../dist-personal/server.js', import.meta.url))
if (
  !outfile ||
  (development &&
    (!isAbsolute(outfile) ||
      resolve(outfile).startsWith(resolve(consoleDir, '..') + sep) ||
      !outfile.endsWith('/app/console/dist-personal/server.js')))
)
  throw new Error('联调服务只写入独立的暂存目录')
const webDir = fileURLToPath(new URL(release ? '../dist-release/web/' : '../dist/', import.meta.url))

const SUBSCRIPTION_MARKERS = ['claude auth login', 'subscriptionType', '终端里的登录']

const RELEASE_MARKERS = [
  ...SUBSCRIPTION_MARKERS,
  'create-video',
  'remotion upgrade',
  'Remotion 的公司许可',
  'Remotion company license',
  'remotion.dev/license',
  'remotion.media',
]

const externalPackages: Plugin = {
  name: 'external-packages',
  setup(builder) {
    builder.onResolve({ filter: /^[^./]/ }, (args) =>
      args.path.startsWith('@dfs/') ? undefined : { path: args.path, external: true },
    )
  },
}

async function bundle(entry: string, out: string, format: 'esm' | 'cjs' = 'esm') {
  const bundled = await build({
    absWorkingDir: consoleDir,
    entryPoints: [entry],
    outfile: out,
    write: false,
    bundle: true,
    platform: 'node',
    format,
    target: 'node24',
    minifySyntax: true,
    legalComments: 'none',
    define: { ...editionDefine(mode), __DFS_DEVELOPMENT__: JSON.stringify(development) },
    plugins: format === 'cjs' ? [] : [externalPackages],
    logLevel: 'warning',
  })
  const folded = await transform(bundled.outputFiles[0].text, {
    format,
    platform: 'node',
    target: 'node24',
    minifySyntax: true,
    legalComments: 'none',
  })
  if (
    !development &&
    (folded.code.includes('DFS_CONSOLE_DEV_VERIFY') || folded.code.includes('function developmentHost('))
  )
    throw new Error('常规包里不能带联调启动器的换版入口')
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, folded.code)
}

await bundle('server/main.ts', outfile)
await bundle('server/migration-listener.ts', join(dirname(outfile), 'migration-listener.js'))
if (!development) {
  await bundle('server/service/cli.ts', join(dirname(outfile), 'service.js'))
  await bundle('server/service/resume-monitor.ts', join(dirname(outfile), 'resume-monitor.js'))
  await bundle('server/service/launcher.ts', join(dirname(outfile), 'launcher.js'))
  await bundle('server/service/mac-main.ts', join(dirname(outfile), 'mac-entry.cjs'), 'cjs')
}

if (mode !== 'personal') {
  const setupCheck = join(dirname(outfile), 'setup-check.cjs')
  if (release) await bundle('server/service/setup-check-main.ts', setupCheck, 'cjs')
  const markers = release ? RELEASE_MARKERS : SUBSCRIPTION_MARKERS
  const files = [
    ...(release ? [setupCheck] : []),
    outfile,
    join(dirname(outfile), 'migration-listener.js'),
    join(dirname(outfile), 'service.js'),
    join(dirname(outfile), 'launcher.js'),
    join(dirname(outfile), 'resume-monitor.js'),
    join(dirname(outfile), 'mac-entry.cjs'),
    ...readdirSync(webDir, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.(js|html)$/.test(file))
      .map((file) => join(webDir, file)),
  ]
  const leaked = files.flatMap((file) => {
    const text = readFileSync(file, 'utf8')
    return markers.filter((marker) => text.includes(marker)).map((marker) => `${file}：${marker}`)
  })
  if (leaked.length) {
    console.error(`${mode} 构建里还有应裁剪的代码：\n${leaked.join('\n')}`)
    process.exit(1)
  }
}
console.log(`${release ? '发布版' : '自用版'}的服务：${outfile}`)
