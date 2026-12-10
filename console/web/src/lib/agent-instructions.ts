import { copyOf, ENGINE_NAMES, ENGINES, type Engine, formatList } from '@dfs/contracts'
import { agentInstructionsCopy } from '../copy/lib/agent-instructions'

export function engineTag(engines: readonly Engine[] | null) {
  if (!engines) return null
  if (ENGINES.every((engine) => engines.includes(engine))) return copyOf(agentInstructionsCopy).anyEngine
  return copyOf(agentInstructionsCopy).onlyEngines(formatList(engines.map((engine) => ENGINE_NAMES[engine])))
}

export function withoutTitleHeading(text: string, title: string) {
  const heading = /^#{1,6}[ \t]+(.+?)[ \t#]*(?:\r?\n|$)/.exec(text)
  return heading?.[1]?.trim() === title ? text.slice(heading[0].length).trimStart() : text
}

export function skillActionPath(plugin: string, skill: string, action: 'remove' | 'restore') {
  return `/api/agent-skills/${encodeURIComponent(plugin)}/${encodeURIComponent(skill)}/${action}`
}
