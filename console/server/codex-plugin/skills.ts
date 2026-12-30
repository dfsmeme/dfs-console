import { copyOf, type Language } from '@dfs/contracts'
import { codexSkillsText } from '../agent-text/codex-plugin/skills.ts'

export const CODEX_SKILL = 'dfs-video'

export function pluginSkills(language: Language): Record<string, string> {
  const { description, body } = copyOf(codexSkillsText, language)
  return {
    [`skills/${CODEX_SKILL}/SKILL.md`]: `---\nname: ${CODEX_SKILL}\ndescription: ${JSON.stringify(description)}\n---\n\n${body}\n`,
  }
}
