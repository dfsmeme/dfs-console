import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { type Language, parsePluginManifest } from '@dfs/contracts'
import { withAgentLanguage } from './agent-language.ts'

export function readAgentGuide(testUrl: string) {
  const root = fileURLToPath(new URL('../', testUrl))
  const raw = JSON.parse(readFileSync(path.join(root, 'manifest.json'), 'utf8'))
  const parsed = parsePluginManifest(raw)
  if (!parsed.ok) throw new Error(parsed.problem)
  const { manifest } = parsed
  const guide = manifest.agentGuide.map((part) => readFileSync(path.join(root, part.file), 'utf8')).join('\n\n')
  const skillsDir = path.join(root, manifest.skills ?? 'skills')
  const skills = Object.fromEntries(
    readdirSync(skillsDir).map((name) => [name, readFileSync(path.join(skillsDir, name, 'SKILL.md'), 'utf8')]),
  )
  return { apiVersion: raw.apiVersion, manifest, guide, skillsDir, skills }
}

export function sectionsOf(text: string) {
  return [...text.matchAll(/^##\s+(.+)$/gm)].map((match) => match[1]?.trim())
}

export function toolListing(language: Language, tools: () => unknown[], instructions: () => string) {
  const texts: string[] = []
  function schema(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(schema)
    if (!value || typeof value !== 'object') return value
    const result: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value)) {
      if (key === 'description' || key === 'title') {
        if (typeof item === 'string') texts.push(item)
      } else result[key] = schema(item)
    }
    return result
  }
  return withAgentLanguage(language, () => ({ schema: schema(tools()), texts, instructions: instructions() }))
}
