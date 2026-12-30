import { bilingual } from '@dfs/contracts'

export const projectStoreCopy = bilingual({
  zh: {
    changedElsewhere: (current: number | null, expected: number | null) =>
      `分镜已在别处修改（${current} ≠ ${expected}）`,
  },
  en: {
    changedElsewhere: (current: number | null, expected: number | null) =>
      `The storyboard was changed elsewhere (${current} ≠ ${expected})`,
  },
})
