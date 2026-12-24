import { copyOf, type Language } from '@dfs/contracts'
import { codexSkillsText } from '../agent-text/codex-plugin/skills.ts'

export const CODEX_SKILLS = {
  'dfs-video': 'video',
  'dfs-timeline': 'timeline',
  'dfs-publishing': 'publishing',
} as const

export function pluginSkills(language: Language): Record<string, string> {
  const text = copyOf(codexSkillsText, language)
  return Object.fromEntries(
    Object.entries(CODEX_SKILLS).map(([name, key]) => {
      const { description, body } = text[key]
      return [
        `skills/${name}/SKILL.md`,
        `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n---\n\n${body}\n`,
      ]
    }),
  )
}
