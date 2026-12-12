import { bilingual } from '@dfs/contracts'

export const motionNoteAgentText = bilingual({
  zh: {
    intro:
      '[负责人在剪辑里看样片，对一条动效写了一句意见，请照着改这条动效和样片里它那一段：先读 skill『做样片』（shotlist-animatic）]',
    composition: (id: unknown) => `合成：${id}`,
    at: (where: unknown, time: unknown, seconds: unknown) => `开头在 ${where}，${time}，${seconds} 秒`,
    withImage: '附图是这条动效开头那一刻的截图。',
    noImage: '这条动效开头的截图没截出来。',
  },
  en: {
    intro:
      '[The user was watching the sample in the editor and wrote a comment on one motion; please change this motion and its part of the sample: first read the skill "Build the sample" (shotlist-animatic)]',
    composition: (id: unknown) => `Composition: ${id}`,
    at: (where: unknown, time: unknown, seconds: unknown) => `Starts at ${where}, ${time}, ${seconds} s`,
    withImage: 'The attached image is a screenshot of the moment this motion starts.',
    noImage: 'The screenshot of the moment this motion starts could not be captured.',
  },
})
