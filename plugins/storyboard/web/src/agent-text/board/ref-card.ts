import { bilingual } from '@dfs/contracts'

export const refCardAgentText = bilingual({
  zh: {
    panelIntro: (at: unknown, name: unknown) => (name ? `分镜表里的第 ${at} 条「${name}」` : `分镜表里的第 ${at} 条`),
    idLine: (id: unknown) => `- ID：${id}`,
    voiceLine: (voice: unknown) => `- 口播：${voice}`,
    toolNote: '要看全文用 get_panels，panels 里写这个 ID',
  },
  en: {
    panelIntro: (at: unknown, name: unknown) =>
      name ? `Panel ${at} "${name}" from the storyboard` : `Panel ${at} from the storyboard`,
    idLine: (id: unknown) => `- ID: ${id}`,
    voiceLine: (voice: unknown) => `- Voiceover: ${voice}`,
    toolNote: 'Use get_panels with this ID in panels for the full text',
  },
})
