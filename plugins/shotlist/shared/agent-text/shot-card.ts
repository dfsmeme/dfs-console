import { bilingual } from '@dfs/contracts'

export const shotCardAgentText = bilingual({
  zh: {
    refShot: (number: unknown) => `镜头表的第 ${number} 个镜头`,
    refId: (id: unknown) => `镜头 ID：${id}`,
    refVoice: (text: unknown) => `口播：${text}`,
    refTool: '要看详情用镜头表的 get_shots。',
  },
  en: {
    refShot: (number: unknown) => `Shot ${number} in the shot list`,
    refId: (id: unknown) => `Shot ID: ${id}`,
    refVoice: (text: unknown) => `Voiceover: ${text}`,
    refTool: 'Read the details with the shot list tool get_shots.',
  },
})
