import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ambientLanguage,
  copyOf,
  DEFAULT_FRAME_SIZE,
  ENGINE_NAMES,
  type Engine,
  type Language,
  REMOTION_VERSION,
} from '@dfs/contracts'
import { killChildTree, spawnCommand } from '@dfs/contracts/process'
import { REMOTION_ENGINE } from '../shared/edition.ts'
import { withDetail } from '../shared/error-detail.ts'
import { projectCreationAgentText } from './agent-text/project-creation.ts'
import { engineScaffoldCopy } from './copy/engine-scaffold.ts'
import { personalCopy } from './copy/personal.ts'

type Env = Record<string, string | undefined>

export const HYPERFRAMES_VERSION = '0.10.6'
export const GSAP_FALLBACK_VERSION = '3.15.0'
export const GSAP_LOCAL_SCRIPT = 'node_modules/gsap/dist/gsap.min.js'
export const COMMAND_TIMEOUT_MS = 5 * 60_000
const OUTPUT_LINES = 40
const REMOTION_MARKER = 'node_modules/remotion/package.json'
const GSAP_CDN = /https:\/\/cdn\.jsdelivr\.net\/npm\/gsap@([\w.-]+)\/dist\/gsap\.min\.js/g
const HYPERFRAMES_QUIET = {
  HYPERFRAMES_NO_TELEMETRY: '1',
  DO_NOT_TRACK: '1',
  HYPERFRAMES_NO_UPDATE_CHECK: '1',
  HYPERFRAMES_NO_AUTO_INSTALL: '1',
}
const NETWORK_ERROR = /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|getaddrinfo|network/i
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[A-Za-z]`, 'g')

export interface CommandResult {
  ok: boolean
  missing: boolean
  timedOut: boolean
  output: string
}

export type CommandRunner = (
  command: string,
  args: string[],
  options: { cwd: string; env: Env; onLine: (line: string) => void },
) => Promise<CommandResult>

export function cleanLine(line: string) {
  return line.replace(ANSI, '').trim()
}

export function outputTail(text: string) {
  return text
    .split(/\r\n|\r|\n/)
    .map(cleanLine)
    .filter(Boolean)
    .slice(-OUTPUT_LINES)
    .join('\n')
}

export const runCommand: CommandRunner = (command, args, { cwd, env, onLine }) =>
  new Promise((resolve) => {
    let output = ''
    let pending = ''
    let timedOut = false
    const child = spawnCommand(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], group: true })
    const timer = setTimeout(() => {
      timedOut = true
      killChildTree(child, 'SIGTERM')
    }, COMMAND_TIMEOUT_MS)
    const take = (chunk: Buffer) => {
      const text = chunk.toString('utf8')
      output = `${output}${text}`.slice(-64 * 1024)
      const lines = `${pending}${text}`.split(/\r\n|\r|\n/)
      pending = lines.pop() ?? ''
      const last = lines.map(cleanLine).filter(Boolean).at(-1)
      if (last) onLine(last)
    }
    child.stdout?.on('data', take)
    child.stderr?.on('data', take)
    child.on('error', (error) => {
      clearTimeout(timer)
      const missing = (error as NodeJS.ErrnoException).code === 'ENOENT'
      resolve({ ok: false, missing, timedOut: false, output: missing ? '' : error.message })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ ok: code === 0 && !timedOut, missing: false, timedOut, output: outputTail(output) })
    })
  })

export function commandEnvironment(base: Env, engine: Engine): Env {
  const env: Env = {}
  for (const [key, value] of Object.entries(base)) {
    if (value === undefined || key.startsWith('npm_') || key === 'INIT_CWD') continue
    env[key] = value
  }
  return { ...env, NO_COLOR: '1', FORCE_COLOR: '0', ...(engine === 'hyperframes' ? HYPERFRAMES_QUIET : {}) }
}

export function scaffoldCommand(engine: Engine, dir: string): string[] {
  return REMOTION_ENGINE && engine === 'remotion'
    ? ['--yes', `create-video@${REMOTION_VERSION}`, '--yes', '--blank', dir]
    : ['--yes', `hyperframes@${HYPERFRAMES_VERSION}`, 'init', dir, '--non-interactive', '--skip-skills']
}

export const REMOTION_PIN_COMMAND = [
  '--no-install',
  'remotion',
  'upgrade',
  '--version',
  REMOTION_VERSION,
  '--skip-skills',
]

function failure(what: string, result: CommandResult, tool: string) {
  if (result.missing) return copyOf(engineScaffoldCopy).noTool(what, tool)
  if (result.timedOut)
    return withDetail(copyOf(engineScaffoldCopy).timedOut(what, COMMAND_TIMEOUT_MS / 60_000), result.output)
  const reason = NETWORK_ERROR.test(result.output)
    ? copyOf(engineScaffoldCopy).noNpm
    : copyOf(engineScaffoldCopy).commandFailed
  return withDetail(copyOf(engineScaffoldCopy).failed(what, reason), result.output)
}

export interface ScaffoldOptions {
  projectDir: string
  engineDir: string
  engine: Engine
  env: Env
  run: CommandRunner
  onLine: (line: string) => void
}

export async function scaffoldEngine({ projectDir, engineDir, engine, env, run, onLine }: ScaffoldOptions) {
  rmSync(join(projectDir, engineDir), { recursive: true, force: true })
  const what = copyOf(engineScaffoldCopy).create(
    REMOTION_ENGINE && engine === 'remotion' ? 'create-video' : 'hyperframes init',
    ENGINE_NAMES[engine],
  )
  const result = await run('npx', scaffoldCommand(engine, engineDir), {
    cwd: projectDir,
    env: commandEnvironment(env, engine),
    onLine,
  })
  if (!result.ok) return failure(what, result, 'npx')
  const marker = engine === 'remotion' ? REMOTION_MARKER : 'index.html'
  if (!existsSync(join(projectDir, engineDir, marker)))
    return withDetail(copyOf(engineScaffoldCopy).noMarker(what, engineDir, marker), result.output)
  if (engine === 'hyperframes') {
    const problem = frameEngine(projectDir, engineDir, engine)
    if (problem) return problem
    patchHyperframesAgentDocs(projectDir, engineDir)
    return null
  }
  return (await pinRemotion({ projectDir, engineDir, env, run, onLine })) ?? frameEngine(projectDir, engineDir, engine)
}

const HYPERFRAMES_AGENT_DOCS = ['AGENTS.md', 'CLAUDE.md'] as const

export function prependHyperframesNotice(content: string, language: Language = ambientLanguage()) {
  const line = `> ${projectCreationAgentText[language].hyperframesNotice}`
  if (content.startsWith(line)) return content
  return `${line}\n\n${content}`
}

export function patchHyperframesAgentDocs(
  projectDir: string,
  engineDir: string,
  language: Language = ambientLanguage(),
) {
  const dir = join(projectDir, engineDir)
  for (const name of HYPERFRAMES_AGENT_DOCS) {
    const file = join(dir, name)
    if (!existsSync(file)) continue
    writeFileSync(file, prependHyperframesNotice(readFileSync(file, 'utf8'), language))
  }
}

const HYPERFRAMES_VIEWPORT = /(<meta\s+name="viewport"\s+content=")[^"]*(")/
const HYPERFRAMES_PAGE_RULE = /(html,\s*body\s*\{)([^}]*)(\})/
const HYPERFRAMES_ROOT = /<[a-z]+\b[^>]*\bdata-composition-id="[^"]*"[^>]*>/
const REMOTION_COMPOSITION = /<Composition\b[^>]*?\/?>/g
const HAS_COMPOSITION = /<Composition\b/

function setAttribute(tag: string, name: string, value: number) {
  const pattern = new RegExp(`(\\s${name}=")\\d+(")`)
  return pattern.test(tag) ? tag.replace(pattern, `$1${value}$2`) : null
}

function setJsxNumber(tag: string, name: string, value: number) {
  const pattern = new RegExp(`(\\s${name}=\\{\\s*)\\d+(\\s*\\})`)
  return pattern.test(tag) ? tag.replace(pattern, `$1${value}$2`) : null
}

function setCssLength(rule: string, name: 'width' | 'height', value: number) {
  const pattern = new RegExp(`((?:^|[\\s;])${name}:\\s*)\\d+px`)
  return pattern.test(rule) ? rule.replace(pattern, `$1${value}px`) : null
}

export function frameHyperframes(html: string) {
  const { width, height } = DEFAULT_FRAME_SIZE
  const viewport = HYPERFRAMES_VIEWPORT.exec(html)
  const page = HYPERFRAMES_PAGE_RULE.exec(html)
  const root = HYPERFRAMES_ROOT.exec(html)?.[0]
  const sizedRoot = root && setAttribute(setAttribute(root, 'data-width', width) ?? '', 'data-height', height)
  const pageWidth = page && setCssLength(page[2] as string, 'width', width)
  const pageBody = pageWidth && setCssLength(pageWidth, 'height', height)
  if (!viewport || !pageBody || !root || !sizedRoot) return null
  return html
    .replace(HYPERFRAMES_VIEWPORT, `$1width=${width}, height=${height}$2`)
    .replace(HYPERFRAMES_PAGE_RULE, (_all, open: string, _body: string, close: string) => `${open}${pageBody}${close}`)
    .replace(root, () => sizedRoot)
}

export function frameRemotion(source: string) {
  const { width, height } = DEFAULT_FRAME_SIZE
  const tags = source.match(REMOTION_COMPOSITION) ?? []
  if (tags.length !== 1) return null
  const tag = tags[0] as string
  const sized = setJsxNumber(setJsxNumber(tag, 'width', width) ?? '', 'height', height)
  return sized ? source.replace(tag, () => sized) : null
}

function sourceFiles(dir: string) {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && /\.(tsx|jsx)$/.test(entry.name))
      .map((entry) => join(dir, entry.name))
  } catch {
    return []
  }
}

function frameEngine(projectDir: string, engineDir: string, engine: Engine) {
  const { width, height } = DEFAULT_FRAME_SIZE
  const what = copyOf(engineScaffoldCopy).orientation(ENGINE_NAMES[engine], width, height)
  const dir = join(projectDir, engineDir)
  if (engine === 'hyperframes') {
    const entry = join(dir, 'index.html')
    const framed = frameHyperframes(readFileSync(entry, 'utf8'))
    if (!framed) return copyOf(engineScaffoldCopy).noSize(what, engineDir)
    writeFileSync(entry, framed)
    return null
  }
  const found = sourceFiles(join(dir, 'src'))
    .map((file) => ({ file, text: readFileSync(file, 'utf8') }))
    .filter(({ text }) => HAS_COMPOSITION.test(text))
  const framed = found.length === 1 && found[0] ? frameRemotion(found[0].text) : null
  if (!framed || !found[0]) return copyOf(engineScaffoldCopy).noComposition(what, engineDir)
  writeFileSync(found[0].file, framed)
  return null
}

function installedRemotion(dir: string) {
  try {
    const parsed = JSON.parse(readFileSync(join(dir, REMOTION_MARKER), 'utf8')) as { version?: unknown }
    return typeof parsed.version === 'string' ? parsed.version : null
  } catch {
    return null
  }
}

async function pinRemotion({ projectDir, engineDir, env, run, onLine }: Omit<ScaffoldOptions, 'engine'>) {
  if (!REMOTION_ENGINE) return null
  const dir = join(projectDir, engineDir)
  if (installedRemotion(dir) === REMOTION_VERSION) return null
  const what = copyOf(personalCopy).upgrade(REMOTION_VERSION)
  const result = await run('npx', REMOTION_PIN_COMMAND, { cwd: dir, env: commandEnvironment(env, 'remotion'), onLine })
  if (!result.ok) return failure(what, result, 'npx')
  const installed = installedRemotion(dir)
  if (installed === REMOTION_VERSION) return null
  const found = installed
    ? copyOf(engineScaffoldCopy).installed(installed)
    : copyOf(engineScaffoldCopy).versionUnreadable(engineDir, REMOTION_MARKER)
  return withDetail(copyOf(engineScaffoldCopy).commandDone(what, found), result.output)
}

export function localizeGsap(html: string) {
  const versions = [...html.matchAll(GSAP_CDN)].map((match) => match[1] as string)
  return { html: html.replace(GSAP_CDN, GSAP_LOCAL_SCRIPT), version: versions[0] ?? GSAP_FALLBACK_VERSION }
}

export async function installGsap({ projectDir, engineDir, env, run, onLine }: Omit<ScaffoldOptions, 'engine'>) {
  const dir = join(projectDir, engineDir)
  const entry = join(dir, 'index.html')
  const { html, version } = localizeGsap(readFileSync(entry, 'utf8'))
  const result = await run('npm', ['install', '--save-exact', '--no-audit', '--no-fund', `gsap@${version}`], {
    cwd: dir,
    env: commandEnvironment(env, 'hyperframes'),
    onLine,
  })
  if (!result.ok) return failure(copyOf(engineScaffoldCopy).gsap(version), result, 'npm')
  writeFileSync(entry, html)
  return null
}
