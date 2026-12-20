import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  copyOf,
  type EngineProject,
  engineLookOf,
  HYPERFRAMES_ENTRY,
  normalEngineDir,
  ROOT_ENGINE_DIR,
} from '@dfs/contracts'
import { REMOTION_ENGINE } from '@dfs/plugin-server/edition'
import { installGsap, runCommand, type ScaffoldOptions, scaffoldEngine } from '@dfs/plugin-server/engine-scaffold'
import { storeRootOf, viteAllowList } from '@dfs/plugin-server/routing'
import { build, normalizePath } from 'vite'
import type { EngineOption } from '../shared/api.ts'
import { NO_REMOTION_CHOICE } from '../shared/edition.ts'
import { enginesCopy } from './copy/engines.ts'
import { checkHyperframes } from './hyperframes-check.ts'
import { publicFileNames } from './project.ts'
import { hyperframesRoot } from './renders/engine.ts'
import { CONFIG_FILES, describeRepo, missingDependencies } from './repo.ts'
import { SOURCE_EXTENSION } from './watch.ts'

export function identity(file: string, content = false) {
  const info = lstatSync(file, { throwIfNoEntry: false, bigint: true })
  return info ? [info.dev, info.ino, info.birthtimeNs, content ? info.mtimeNs : ''].join(':') : ''
}

export function candidate(root: string, dir: string): EngineOption {
  const folder = path.join(root, dir)
  const copy = copyOf(enginesCopy)
  if (
    normalEngineDir(dir) !== dir ||
    dir.split('/').includes('node_modules') ||
    dir.includes(':') ||
    realpathSync(folder) !== folder ||
    !statSync(folder).isDirectory()
  )
    throw new Error(copy.invalid)
  const hash = createHash('sha256').update(identity(folder))
  const read = (name: string) => {
    const file = path.join(folder, name)
    const info = lstatSync(file, { throwIfNoEntry: false })
    if (!info?.isFile()) return null
    const text = readFileSync(file, 'utf8')
    hash.update(identity(file, true)).update(text)
    return text
  }
  const looks =
    engineLookOf(read) ?? (/\bdata-composition-id\s*=/i.test(read(HYPERFRAMES_ENTRY) ?? '') ? 'hyperframes' : null)
  return { dir, looks, version: hash.digest('hex') }
}

export function vacant(root: string, dir: string) {
  if (normalEngineDir(dir) !== dir || dir === ROOT_ENGINE_DIR || /[/:]/.test(dir) || dir === 'node_modules')
    throw new Error(copyOf(enginesCopy).invalid)
  if (lstatSync(path.join(root, dir), { throwIfNoEntry: false })) throw new Error(copyOf(enginesCopy).occupied)
}

export async function createTarget(
  projectDir: string,
  engine: EngineProject['engine'],
  signal: AbortSignal,
  onLine: (line: string) => void,
) {
  const env = { ...process.env }
  for (const key of Object.keys(env)) if (/^GIT_/i.test(key)) delete env[key]
  env.GIT_CEILING_DIRECTORIES = path.dirname(projectDir)
  const opts: ScaffoldOptions = {
    projectDir,
    engineDir: 'video',
    engine,
    env,
    onLine,
    run: (cmd, args, options) => {
      signal.throwIfAborted()
      return runCommand(cmd, args, { ...options, signal })
    },
  }
  if (REMOTION_ENGINE && engine === 'remotion') {
    const init = await opts.run('git', ['init', '--quiet', '--template='], { cwd: projectDir, env, onLine })
    if (!init.ok && !init.missing) throw new Error(init.output || copyOf(enginesCopy).invalid)
  }
  const problem = (await scaffoldEngine(opts)) ?? (engine === 'hyperframes' ? await installGsap(opts) : null)
  if (problem) throw new Error(problem)
}

function checkedFiles(dir: string) {
  const versions = new Map<string, string>()
  const version = (file: string) => {
    const stamp = identity(file, true)
    if (!stamp || !(SOURCE_EXTENSION.test(file) || /\.(html?|css)$/i.test(file))) return stamp
    const real = realpathSync(file)
    if (!real.startsWith(dir + path.sep) || !statSync(real).isFile()) throw new Error(copyOf(enginesCopy).invalid)
    return createHash('sha256').update(stamp).update(readFileSync(real)).digest('hex')
  }
  return {
    add(file: string) {
      if (!versions.has(file)) versions.set(file, version(file))
    },
    unchanged: () => [...versions].every(([file, before]) => version(file) === before),
  }
}

export async function checkTarget(repo: string, project: EngineProject) {
  const dir = path.join(repo, project.dir)
  const copy = copyOf(enginesCopy)
  const checked = checkedFiles(dir)
  if (project.engine === 'hyperframes') {
    const files = new Set<string>()
    const [issue] = await checkHyperframes(dir, files)
    if (issue) throw new Error(`${issue.file} · ${issue.message}`)
    if (!hyperframesRoot(dir)) throw new Error(copy.invalidEntry)
    for (const file of files) checked.add(path.join(dir, file))
    return { ready: checked.unchanged, probe: null }
  }
  if (!REMOTION_ENGINE) throw new Error(NO_REMOTION_CHOICE())
  const described = describeRepo(repo, project.dir)
  if (!described.ok) throw new Error(described.problem.message)
  const { entryFile, packageJson } = described.layout
  const rel = path.relative(dir, realpathSync(entryFile))
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error(copy.invalid)
  const missing = missingDependencies(dir, packageJson)
  if (missing.length) throw new Error(copy.missing(missing.join(', ')))
  checked.add(entryFile)
  for (const file of CONFIG_FILES) checked.add(path.join(dir, file))
  const probe = normalizePath(fileURLToPath(new URL('../web/src/remotion/check-compositions.tsx', import.meta.url)))
  const editor = fileURLToPath(new URL('..', import.meta.url))
  const dependencies = storeRootOf(editor) ?? storeRootOf(path.resolve(editor, '..', '..'))
  const allowed = viteAllowList([dir, editor, dependencies])
  const output = await build({
    root: editor,
    resolve: { dedupe: ['react', 'react-dom', 'remotion', '@remotion/player'] },
    plugins: [
      {
        name: 'editor:check-compositions',
        enforce: 'pre',
        load(id) {
          const file = id.split('?')[0] as string
          if (!path.isAbsolute(file)) return
          const absolute = realpathSync(file)
          if (!allowed.some((root) => absolute.startsWith(path.resolve(root) + path.sep))) throw new Error(copy.invalid)
          if (absolute.startsWith(dir + path.sep) && !normalizePath(absolute).includes('/node_modules/'))
            checked.add(absolute)
        },
        transform(code, id) {
          if (id === probe) return `import ${JSON.stringify(normalizePath(entryFile))};\n${code}`
        },
      },
    ],
    configFile: false,
    css: { postcss: { plugins: [] } },
    envFile: false,
    publicDir: false,
    logLevel: 'silent',
    build: {
      write: false,
      target: 'esnext',
      rolldownOptions: { input: probe, output: { codeSplitting: false } },
    },
  })
  let script = ''
  for (const result of [output].flat()) {
    if (!('output' in result)) throw new Error(copy.invalidEntry)
    for (const chunk of result.output) {
      if (chunk.type === 'chunk' && chunk.isEntry) script = Buffer.from(chunk.code).toString('base64')
    }
  }
  if (!script) throw new Error(copy.invalidEntry)
  const publicFiles = publicFileNames(described.layout)
  return {
    probe: { script, publicFiles },
    ready: () =>
      checked.unchanged() &&
      missingDependencies(dir, packageJson).length === 0 &&
      JSON.stringify(publicFileNames(described.layout)) === JSON.stringify(publicFiles),
  }
}
