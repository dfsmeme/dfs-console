import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { build, type Plugin, transform } from 'esbuild'

export const SOURCE_DIR = 'server'

export const OUT_DIR = 'dist-server'

const URL_REFERENCE = /new URL\(\s*(['"])([^'"]+)\1\s*,\s*import\.meta\.url\s*\)/g

export function outputOf(pluginDir: string, source: string) {
  const inside = relative(join(pluginDir, SOURCE_DIR), source)
  return join(pluginDir, OUT_DIR, inside.replace(/\.ts$/, '.js'))
}

function isSource(pluginDir: string, file: string) {
  const inside = relative(join(pluginDir, SOURCE_DIR), file)
  return !inside.startsWith('..') && file.endsWith('.ts')
}

function urlFrom(fromFile: string, target: string) {
  let path = relative(dirname(fromFile), target).split(sep).join('/')
  if (!path) path = '.'
  if (!path.startsWith('.')) path = `./${path}`
  return path
}

export function rewriteUrls(
  pluginDir: string,
  source: string,
  entryOut: string,
  text: string,
  found: (worker: string) => void = () => {},
) {
  return text.replace(URL_REFERENCE, (_match, quote: string, reference: string) => {
    const directory = reference.endsWith('/') || reference === '.' || reference === '..'
    let target = resolve(dirname(source), reference)
    if (isSource(pluginDir, target)) {
      found(target)
      target = outputOf(pluginDir, target)
    }
    const url = urlFrom(entryOut, target)
    return `new URL(${quote}${directory ? `${url.replace(/\/$/, '')}/` : url}${quote}, import.meta.url)`
  })
}

export function commandEntry(command: readonly string[]) {
  return command[0] === 'tsx' ? (command[1] ?? null) : null
}

export function compiledCommand(command: readonly string[]) {
  const entry = commandEntry(command)
  if (!entry) return [...command]
  const out = entry.replace(new RegExp(`^${SOURCE_DIR}/`), `${OUT_DIR}/`).replace(/\.ts$/, '.js')
  return ['node', out, ...command.slice(2)]
}

function plugins(pluginDir: string, entryOut: string, found: (worker: string) => void): Plugin[] {
  return [
    {
      name: 'external-packages',
      setup(builder) {
        builder.onResolve({ filter: /^[^./]/ }, (args) =>
          args.path.startsWith('@dfs/') ? undefined : { path: args.path, external: true },
        )
      },
    },
    {
      name: 'compiled-urls',
      setup(builder) {
        builder.onLoad({ filter: /\.ts$/ }, (args) => {
          const text = readFileSync(args.path, 'utf8')
          if (!text.includes('import.meta.url')) return undefined
          return { contents: rewriteUrls(pluginDir, args.path, entryOut, text, found), loader: 'ts' }
        })
      },
    },
  ]
}

export async function bundlePlugin(
  pluginDir: string,
  entry: string,
  define: Record<string, string>,
  targetDir: string = pluginDir,
) {
  const pending = [resolve(pluginDir, entry)]
  const done = new Set<string>()
  while (pending.length) {
    const source = pending.pop() as string
    if (done.has(source)) continue
    done.add(source)
    const outfile = outputOf(pluginDir, source)
    const target = join(targetDir, relative(pluginDir, outfile))
    const options = {
      platform: 'node',
      format: 'esm',
      target: 'node24',
      minifySyntax: true,
      legalComments: 'none',
    } as const
    await build({
      ...options,
      absWorkingDir: pluginDir,
      entryPoints: [source],
      outfile: target,
      bundle: true,
      define,
      plugins: plugins(pluginDir, outfile, (worker) => pending.push(worker)),
      logLevel: 'warning',
    })
    if (define.__DFS_RELEASE__ === 'true') {
      const folded = await transform(readFileSync(target), { ...options, treeShaking: true })
      writeFileSync(target, folded.code)
    }
  }
  return [...done].map((source) => relative(pluginDir, outputOf(pluginDir, source)))
}
