import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, type Plugin, transform } from 'esbuild'
import { releaseDefine } from './edition.ts'

const release = !process.argv.includes('--personal')
const consoleDir = fileURLToPath(new URL('../', import.meta.url))
const outfile = fileURLToPath(
  new URL(release ? '../dist-release/server.js' : '../dist-personal/server.js', import.meta.url),
)
const webDir = fileURLToPath(new URL(release ? '../dist-release/web/' : '../dist/', import.meta.url))

const RELEASE_MARKERS = [
  'claude auth login',
  'subscriptionType',
  '终端里的登录',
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

async function bundle(entry: string, out: string) {
  const bundled = await build({
    absWorkingDir: consoleDir,
    entryPoints: [entry],
    outfile: out,
    write: false,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    minifySyntax: true,
    legalComments: 'none',
    define: releaseDefine(release),
    plugins: [externalPackages],
    logLevel: 'warning',
  })
  const folded = await transform(bundled.outputFiles[0].text, {
    format: 'esm',
    platform: 'node',
    target: 'node24',
    minifySyntax: true,
    legalComments: 'none',
  })
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, folded.code)
}

await bundle('server/main.ts', outfile)
if (!release) await bundle('server/service/cli.ts', join(dirname(outfile), 'service.js'))

if (release) {
  const files = [
    outfile,
    ...readdirSync(webDir, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.(js|html)$/.test(file))
      .map((file) => join(webDir, file)),
  ]
  const leaked = files.flatMap((file) => {
    const text = readFileSync(file, 'utf8')
    return RELEASE_MARKERS.filter((marker) => text.includes(marker)).map((marker) => `${file}：${marker}`)
  })
  if (leaked.length) {
    console.error(`发布版里还有自用版才有的代码（Claude 订阅、Remotion）：\n${leaked.join('\n')}`)
    process.exit(1)
  }
}
console.log(`${release ? '发布版' : '自用版'}的服务：${outfile}`)
