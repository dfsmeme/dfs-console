import { bilingual } from '@dfs/contracts'

export const dbCopy = bilingual({
  zh: {
    changedElsewhere: (current: string | number | null | undefined, expected: string | number | null | undefined) =>
      `分镜在别处改过了（${current} ≠ ${expected}）`,
  },
  en: {
    changedElsewhere: (current: string | number | null | undefined, expected: string | number | null | undefined) =>
      `The storyboard was changed elsewhere (${current} ≠ ${expected})`,
  },
})
