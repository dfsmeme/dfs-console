import type { Language } from '@dfs/contracts'
import { skillsAgentText } from '../agent-text/agents/skills.ts'

export interface AgentSkill {
  name: string
  description: string
  file: string
}

export interface AgentSkills {
  pluginDir: string
  skillsRoot: string
  skills: AgentSkill[]
}

export const SKILLS_PLUGIN_NAME = 'dfs'

export function skillIndexText(skills: readonly AgentSkill[], language: Language) {
  if (!skills.length) return ''
  const text = skillsAgentText[language]
  return [
    text.heading,
    '',
    text.intro,
    ...skills.map((skill) => text.line(skill.name, skill.description, skill.file)),
  ].join('\n')
}
