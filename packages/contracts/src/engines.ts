import { CONTRACTS_COPY } from './copy.ts'
import { copyOf, formatList, type Language, textLanguage } from './i18n.ts'
import { declaresWebVideo, WEB_ENTRY } from './web-video.ts'

export const ENGINES = ['web', 'remotion', 'hyperframes'] as const
export type Engine = (typeof ENGINES)[number]

export const NEW_PROJECT_ENGINE = 'web' satisfies Engine

export const ENGINE_NAMES: Record<Engine, string> = { web: 'Web', remotion: 'Remotion', hyperframes: 'HyperFrames' }

export const REMOTION_VERSION = '4.0.537'

export const REMOTION_PACKAGE = 'package.json'
export const HYPERFRAMES_CONFIG = 'hyperframes.json'
export const HYPERFRAMES_ENTRY = 'index.html'
export const ROOT_ENGINE_DIR = '.'

export const PROJECT_ENGINE_PATH = 'api/project-engine'
export const PROJECT_FILE = '.dfs/project.json'
export const NEW_ENGINE_DIR = 'video'

export interface EngineProject {
  engine: Engine
  dir: string
}

export function engineProjectPath(dir: string, file: string) {
  return dir === ROOT_ENGINE_DIR ? file : `${dir}/${file}`
}

export function engineProjectSlug(dir: string) {
  return [...new TextEncoder().encode(dir)]
    .map((byte) => {
      const char = String.fromCharCode(byte)
      return /[A-Za-z0-9_-]/.test(char) ? char : `=${byte.toString(16).toUpperCase().padStart(2, '0')}`
    })
    .join('')
}

export function noEngineName(language: Language = textLanguage()) {
  return CONTRACTS_COPY[language].noEngine
}

export function engineDirLabel(dir: string, language: Language = textLanguage()) {
  return dir === ROOT_ENGINE_DIR ? CONTRACTS_COPY[language].rootDir : dir
}

export function engineProjectName({ engine, dir }: EngineProject, language: Language = textLanguage()) {
  return CONTRACTS_COPY[language].engineProjectName(engineDirLabel(dir, language), ENGINE_NAMES[engine])
}

function parseJson(text: string): { value: unknown } | null {
  try {
    return { value: JSON.parse(text) }
  } catch {
    return null
  }
}

function projectFields(text: string | null): Record<string, unknown> | null {
  if (text === null) return null
  const value = parseJson(text)?.value
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

export const NO_ENGINE_KINDS = ['no-file', 'dir-missing', 'unknown-engine'] as const
export type NoEngineKind = (typeof NO_ENGINE_KINDS)[number]

export type ProjectEngine =
  | { ok: true; project: EngineProject }
  | { ok: false; kind: NoEngineKind; reason: string; canChoose: boolean }

export function normalEngineDir(dir: string): string | null {
  const trimmed = dir
    .trim()
    .replace(/^\.\/+/, '')
    .replace(/\/+$/, '')
  if (trimmed === '' || trimmed === ROOT_ENGINE_DIR) return ROOT_ENGINE_DIR
  const parts = trimmed.split('/')
  if (trimmed.startsWith('/') || trimmed.includes('\\') || trimmed.includes('\0')) return null
  return parts.every((part) => part && part !== '.' && part !== '..' && !part.startsWith('.')) ? trimmed : null
}

export function projectEngine(projectFile: string | null, isDir: (dir: string) => boolean): ProjectEngine {
  const copy = copyOf(CONTRACTS_COPY)
  const fields = projectFields(projectFile)
  if (projectFile === null)
    return {
      ok: false,
      kind: 'no-file',
      reason: copy.noProjectFile(PROJECT_FILE),
      canChoose: false,
    }
  if (!fields)
    return {
      ok: false,
      kind: 'no-file',
      reason: copy.badProjectFile(PROJECT_FILE),
      canChoose: false,
    }
  const { engine, engineDir } = fields
  if (engine === undefined && engineDir === undefined)
    return { ok: false, kind: 'unknown-engine', reason: copy.noEngineOrDir(PROJECT_FILE), canChoose: true }
  const known = ENGINES.find((name) => name === engine)
  if (!known) {
    return {
      ok: false,
      kind: 'unknown-engine',
      reason: copy.unknownEngine(
        PROJECT_FILE,
        typeof engine === 'string' && engine ? engine : null,
        formatList(ENGINES),
      ),
      canChoose: true,
    }
  }
  const dir = typeof engineDir === 'string' ? normalEngineDir(engineDir) : null
  if (dir === null) {
    const reason = copy.badEngineDir(PROJECT_FILE, typeof engineDir === 'string' && engineDir ? engineDir : null)
    return { ok: false, kind: 'dir-missing', reason, canChoose: true }
  }
  if (!isDir(dir))
    return {
      ok: false,
      kind: 'dir-missing',
      reason: copy.engineDirMissing(PROJECT_FILE, dir === ROOT_ENGINE_DIR ? null : dir),
      canChoose: true,
    }
  return { ok: true, project: { engine: known, dir } }
}

export function withProjectEngine(projectFile: string | null, project: EngineProject): string | null {
  const fields = projectFields(projectFile)
  if (!fields) return null
  return `${JSON.stringify({ ...fields, engine: project.engine, engineDir: project.dir }, null, 2)}\n`
}

function dependsOnRemotion(pkg: unknown) {
  const fields = (pkg ?? {}) as Record<string, unknown>
  return ['dependencies', 'devDependencies'].some((name) => {
    const deps = fields[name]
    return typeof deps === 'object' && deps !== null && Object.hasOwn(deps, 'remotion')
  })
}

export function engineLookOf(read: (file: string) => string | null): Engine | null {
  if (read(HYPERFRAMES_CONFIG) !== null && read(HYPERFRAMES_ENTRY) !== null) return 'hyperframes'
  if (declaresWebVideo(read(WEB_ENTRY) ?? '')) return 'web'
  const pkg = read(REMOTION_PACKAGE)
  const parsed = pkg === null ? null : parseJson(pkg)
  return parsed && dependsOnRemotion(parsed.value) ? 'remotion' : null
}

export interface EngineCandidate {
  dir: string
  looks: Engine | null
}
