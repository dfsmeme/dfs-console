import { bilingual } from '@dfs/contracts'

export const momentAgentText = bilingual({
  zh: {
    intro: '[负责人在剪辑里看样片，停在这一刻写了一句意见，没有点中画面上的哪一处]',
    composition: (id: unknown) => `合成：${id}`,
    withImage: '附图是这一刻的截图。',
    noImage: '这一刻的截图没截出来。',
  },
  en: {
    intro:
      '[The user was watching the sample in the editor, stopped at this moment and wrote a comment, without picking a spot in the frame]',
    composition: (id: unknown) => `Composition: ${id}`,
    withImage: 'The attached image is a screenshot of this moment.',
    noImage: 'The screenshot of this moment could not be captured.',
  },
})
