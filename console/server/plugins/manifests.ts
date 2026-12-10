import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { copyOf, PLUGIN_MANIFEST_FILE, type PluginManifest, parsePluginManifest } from '@dfs/contracts'
import { manifestsCopy } from '../copy/plugins/manifests.ts'

export const RESERVED_PLUGIN_IDS: readonly string[] = ['console']

export interface LoadedPlugin {
  manifest: PluginManifest
  dir: string
  settingsProblem?: string | null
}

export interface ManifestProblem {
  file: string
  message: string
}

function manifestFiles(path: string) {
  if (!existsSync(path)) return []
  if (statSync(path).isFile()) return [path]
  const direct = join(path, PLUGIN_MANIFEST_FILE)
  if (existsSync(direct)) return [direct]
  return readdirSync(path, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(path, entry.name, PLUGIN_MANIFEST_FILE))
    .filter((file) => existsSync(file))
    .sort()
}

export function loadPluginManifests(paths: string[]) {
  const plugins: LoadedPlugin[] = []
  const problems: ManifestProblem[] = []
  for (const file of paths.flatMap(manifestFiles)) {
    let raw: unknown
    try {
      raw = JSON.parse(readFileSync(file, 'utf8'))
    } catch (error) {
      problems.push({ file, message: copyOf(manifestsCopy).readFailed((error as Error).message) })
      continue
    }
    const parsed = parsePluginManifest(raw)
    if (!parsed.ok) {
      problems.push({ file, message: parsed.problem })
      continue
    }
    const { manifest, settingsProblem } = parsed
    if (RESERVED_PLUGIN_IDS.includes(manifest.id)) {
      problems.push({ file, message: copyOf(manifestsCopy).reservedId(manifest.id) })
      continue
    }
    if (plugins.some((plugin) => plugin.manifest.id === manifest.id)) {
      problems.push({ file, message: copyOf(manifestsCopy).duplicateId(manifest.id) })
      continue
    }
    plugins.push({
      manifest,
      dir: dirname(file),
      settingsProblem: settingsProblem ? copyOf(manifestsCopy).badSettings(file, settingsProblem) : null,
    })
  }
  return { plugins, problems }
}
