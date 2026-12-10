import { bilingual } from '@dfs/contracts'

export const skillsAgentText = bilingual({
  zh: {
    heading: '## skill 索引',
    intro:
      '下面这些 skill 没有自动加载。流程和目录、交接卡片、工具说明点名某个 skill 时，先用读文件的办法读它的 SKILL.md 全文再做：',
    line: (name: string, description: string, file: string) => `- ${name}：${description} → ${file}`,
  },
  en: {
    heading: '## Skill index',
    intro:
      'These skills are not loaded automatically. When the video workflow and guide index, a handoff card or a tool description names a skill, read its full SKILL.md file first, then do the work:',
    line: (name: string, description: string, file: string) => `- ${name}: ${description} → ${file}`,
  },
})
