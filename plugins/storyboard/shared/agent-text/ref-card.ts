import { bilingual } from '@dfs/contracts'

export const refCardAgentText = bilingual({
  zh: {
    group: (ids: string) => `分镜 ID：${ids}。用 get_panels 分批读取所引用的分镜。`,
    panelIntro: (at: unknown, name: unknown) =>
      name ? `分镜表里的第 ${at} 个分镜「${name}」` : `分镜表里的第 ${at} 个分镜`,
    idLine: (id: unknown) => `- ID：${id}`,
    voiceLine: (voice: unknown) => `- 口播：${voice}`,
    toolNote: '要看全文用 get_panels，panels 里写这个 ID',
  },
  en: {
    group: (ids: string) => `Panel IDs: ${ids}. Read these panels in batches using get_panels.`,
    panelIntro: (at: unknown, name: unknown) =>
      name ? `Panel ${at} "${name}" from the storyboard` : `Panel ${at} from the storyboard`,
    idLine: (id: unknown) => `- ID: ${id}`,
    voiceLine: (voice: unknown) => `- Voiceover: ${voice}`,
    toolNote: 'Use get_panels with this ID in panels for the full text',
  },
})
