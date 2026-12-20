import { bilingual } from '@dfs/contracts'

export const skillsAgentText = bilingual({
  zh: {
    heading: '## skill 索引',
    intro: '以下 skill 未自动加载，按需从所列路径读取 SKILL.md 全文。',
    line: (name: string, description: string, file: string) => `- ${name}：${description} → ${file}`,
  },
  en: {
    heading: '## Skill index',
    intro: 'Skills below are not preloaded. Read the full SKILL.md at the listed path when needed.',
    line: (name: string, description: string, file: string) => `- ${name}: ${description} → ${file}`,
  },
})
