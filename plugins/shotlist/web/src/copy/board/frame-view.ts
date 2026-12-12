import { bilingual } from '@dfs/contracts'

export const frameViewCopy = bilingual({
  zh: {
    keyframe: (shot: string | number | null | undefined) => `关键帧 ${shot}`,
  },
  en: {
    keyframe: (shot: string | number | null | undefined) => `Keyframe ${shot}`,
  },
})
