import { bilingual } from '@dfs/contracts'

export const originsCopy = bilingual({
  zh: {
    noKeyframe: (status: string | number | null | undefined) => `分镜没给出关键帧（返回 ${status}）`,
    keyframeFailed: (message: string | number | null | undefined) => `取不到关键帧：${message}`,
  },
  en: {
    noKeyframe: (status: string | number | null | undefined) =>
      `The storyboard didn't return the keyframe (status ${status})`,
    keyframeFailed: (message: string | number | null | undefined) => `Couldn't get the keyframe: ${message}`,
  },
})
