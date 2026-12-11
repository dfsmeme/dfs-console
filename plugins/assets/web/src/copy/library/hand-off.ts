import { bilingual } from '@dfs/contracts'

export const handOffCopy = bilingual({
  zh: {
    handedOff: '已填入对话',
    cardTitle: (name: string | number | null | undefined) => `素材 · ${name}`,
  },
  en: {
    handedOff: 'Added to chat',
    cardTitle: (name: string | number | null | undefined) => `Asset · ${name}`,
  },
})
