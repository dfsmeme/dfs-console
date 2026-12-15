import { bilingual } from '@dfs/contracts'
export const reviewAgentText = bilingual({
  zh: {
    image: (i: number) => `本卡图 ${i}`,
  },
  en: {
    image: (i: number) => `Image ${i} on this card`,
  },
})
