import { bilingual } from '@dfs/contracts'

export const refCardCopy = bilingual({
  zh: {
    panelTitle: (title: string | number | null | undefined) => `分镜 · ${title}`,
    shotTitle: (number: string | number | null | undefined) => `镜头 · ${number}`,
  },
  en: {
    panelTitle: (title: string | number | null | undefined) => `Panel · ${title}`,
    shotTitle: (number: string | number | null | undefined) => `Shot · ${number}`,
  },
})
