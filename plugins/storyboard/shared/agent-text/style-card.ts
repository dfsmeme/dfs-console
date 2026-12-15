import { bilingual } from '@dfs/contracts'

export const styleCardAgentText = bilingual({
  zh: {
    intro: (name: string) => `这个项目用的风格「${name}」`,
    idLine: (id: string) => `- ID：${id}`,
    toolNote: '要看全文用 get_style，写这个 ID',
  },
  en: {
    intro: (name: string) => `The style "${name}" used by this project`,
    idLine: (id: string) => `- ID: ${id}`,
    toolNote: 'Read the full style with get_style, passing this ID',
  },
})
