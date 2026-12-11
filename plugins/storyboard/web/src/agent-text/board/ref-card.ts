import { bilingual } from '@dfs/contracts'

export const refCardAgentText = bilingual({
  zh: {
    panelIntro: (at: unknown, name: unknown) => (name ? `分镜表里的第 ${at} 条「${name}」` : `分镜表里的第 ${at} 条`),
    shotIntro: (at: unknown, number: unknown) => `分镜表里第 ${at} 条的镜头 ${number}`,
    idLine: (id: unknown) => `- ID：${id}`,
    voiceLine: (voice: unknown) => `- 口播：${voice}`,
    pictureLine: (picture: unknown) => `- 画面：${picture}`,
    shotsLine: (numbers: unknown) => `- 镜头：${numbers}`,
    toolNote: '要看全文用 get_panels，panels 里写这个 ID',
  },
  en: {
    panelIntro: (at: unknown, name: unknown) =>
      name ? `Panel ${at} "${name}" from the storyboard` : `Panel ${at} from the storyboard`,
    shotIntro: (at: unknown, number: unknown) => `Shot ${number} of panel ${at} from the storyboard`,
    idLine: (id: unknown) => `- ID: ${id}`,
    voiceLine: (voice: unknown) => `- Voiceover: ${voice}`,
    pictureLine: (picture: unknown) => `- Picture: ${picture}`,
    shotsLine: (numbers: unknown) => `- Shots: ${numbers}`,
    toolNote: 'Use get_panels with this ID in panels for the full text',
  },
})
