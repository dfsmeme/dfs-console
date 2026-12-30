import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ambientLanguage, copyOf, type Engine } from '@dfs/contracts'
import { codexGuideText } from '../agent-text/codex-plugin/guide.ts'
import { type AgentSource, type GuideTopic, guideOn, guideTopics } from '../threads/agent-instructions.ts'
import { CODEX_TOOLS } from './allowed.ts'
import catalog from './catalog.json' with { type: 'json' }

export const GENERAL_TOPIC = 'general'
const CONVENTIONS_FILE = 'AGENTS.md'
const CONVENTIONS_LIMIT = 12_000
const CONVENTIONS_BYTES = 256 * 1024

const RENAMED = Object.entries(CODEX_TOOLS).flatMap(([name, { tool }]) =>
  name === tool ? [] : [[tool, name] as const],
)

const named = (text: string, name: string) => new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(text)

function readConventions(dir: string) {
  let handle: number
  try {
    handle = openSync(join(dir, CONVENTIONS_FILE), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  } catch {
    return null
  }
  try {
    const stat = fstatSync(handle)
    if (!stat.isFile() || stat.size > CONVENTIONS_BYTES) return null
    return readFileSync(handle, 'utf8').trim() || null
  } finally {
    closeSync(handle)
  }
}

export function codexGuide(
  sources: readonly AgentSource[],
  topic: string,
  project: { dir: string; engine: Engine | null } | null,
) {
  const language = ambientLanguage()
  const text = copyOf(codexGuideText)
  const general = topic === GENERAL_TOPIC
  const body = guideOn(sources, general ? null : topic, project?.engine ?? null, language)
  if (body === null) throw new Error(text.unknown(topic))
  const absent = catalog.absent.filter((name) => named(body, name))
  const renamed = RENAMED.filter(([from]) => named(body, from)).map(([from, to]) => text.rename(from, to))
  const parts = [
    [
      text.heading,
      '',
      ...text.rules,
      ...(absent.length ? [text.absent(absent.join(text.separator))] : []),
      ...(renamed.length ? [text.renamed(renamed.join(text.separator))] : []),
    ].join('\n'),
    body,
  ]
  if (general) {
    const { plugins, skills } = guideTopics(sources, language)
    const line = ({ topic, title, summary }: GuideTopic) => text.topic(topic, title, summary)
    parts.push([text.topics, '', ...[...plugins, ...skills].map(line)].join('\n'))
  }
  const conventions = project && readConventions(project.dir)
  if (conventions) {
    parts.push(text.conventions(CONVENTIONS_FILE), conventions.slice(0, CONVENTIONS_LIMIT))
    if (conventions.length > CONVENTIONS_LIMIT) parts.push(text.cut(CONVENTIONS_LIMIT))
  }
  return parts.join('\n\n')
}
