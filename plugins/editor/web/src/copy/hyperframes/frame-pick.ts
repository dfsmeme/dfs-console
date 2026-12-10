import { bilingual } from '@dfs/contracts'

export const framePickCopy = bilingual({
  zh: {
    nameComposition: (name: string | number | null | undefined, composition: string | number | null | undefined) =>
      `${name} 合成 ${composition}`,
    composition: (composition: string | number | null | undefined) => `合成 ${composition}`,
  },
  en: {
    nameComposition: (name: string | number | null | undefined, composition: string | number | null | undefined) =>
      `${name} composition ${composition}`,
    composition: (composition: string | number | null | undefined) => `Composition ${composition}`,
  },
})
