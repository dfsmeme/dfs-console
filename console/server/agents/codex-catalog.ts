import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const CODEX_MODELS_CACHE = 'models_cache.json'
const CATALOG_FILE = /^codex-models-(\d+\.\d+\.\d+)\.json$/

export interface CodexCatalog {
  path: string
  hash: string
}

export function codexWholeVersion(version: string | null | undefined) {
  return /(\d+\.\d+\.\d+)/.exec(version ?? '')?.[1] ?? null
}

function validModels(models: unknown): unknown[] | null {
  if (!Array.isArray(models) || !models.length) return null
  const slugs = new Set<string>()
  for (const model of models) {
    const slug = (model as { slug?: unknown } | null)?.slug
    if (typeof slug !== 'string' || !slug.trim() || slugs.has(slug)) return null
    slugs.add(slug)
  }
  return models
}

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return null
  }
}

export function cachedCodexModels(sharedHome: string, version: string | null): unknown[] | null {
  const whole = codexWholeVersion(version)
  if (!whole) return null
  const cache = readJson(join(sharedHome, CODEX_MODELS_CACHE))
  if (!cache || typeof cache !== 'object') return null
  const { client_version: written, models } = cache as { client_version?: unknown; models?: unknown }
  if (typeof written !== 'string' || codexWholeVersion(written) !== whole) return null
  return validModels(models)
}

export function codexCatalogPath(dir: string, version: string) {
  return join(dir, `codex-models-${version}.json`)
}

function catalogOf(path: string, content: string): CodexCatalog {
  return { path, hash: createHash('sha256').update(content).digest('hex').slice(0, 16) }
}

export function syncCodexCatalog(sharedHome: string, dir: string, version: string | null): CodexCatalog | null {
  const whole = codexWholeVersion(version)
  if (!whole) return null
  const target = codexCatalogPath(dir, whole)
  let current: string | null = null
  try {
    current = readFileSync(target, 'utf8')
  } catch {}
  const models = cachedCodexModels(sharedHome, whole)
  if (!models) {
    if (current === null) return null
    return validModels((readJson(target) as { models?: unknown } | null)?.models) ? catalogOf(target, current) : null
  }
  const content = JSON.stringify({ models })
  if (current !== content) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const temp = `${target}.${process.pid}.tmp`
    writeFileSync(temp, content, { mode: 0o600 })
    renameSync(temp, target)
    for (const name of readdirSync(dir)) {
      if (CATALOG_FILE.test(name) && join(dir, name) !== target) rmSync(join(dir, name), { force: true })
    }
  }
  return catalogOf(target, content)
}

export function codexCatalogArgs(catalog: CodexCatalog | null) {
  return catalog ? ['-c', `model_catalog_json=${JSON.stringify(catalog.path)}`] : []
}
