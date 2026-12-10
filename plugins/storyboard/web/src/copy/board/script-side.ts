import { bilingual } from '@dfs/contracts'

export const scriptSideCopy = bilingual({
  zh: {
    placeTitle: (sentencesCount: string | number | null | undefined) =>
      `分镜意见 · 文案中 ${sentencesCount} 句未落入分镜`,
    script: '文案',
    editScript: '修改文案',
    handSplit: '交给助手拆分',
    unplaced: (unplacedCount: string | number | null | undefined) => `未落入分镜的 ${unplacedCount} 句`,
    handFill: '交给助手补全',
    splitTitle: '拆分镜 · 依据文案',
  },
  en: {
    placeTitle: (sentencesCount: string | number | null | undefined) =>
      `Storyboard notes · ${sentencesCount} script sentences not in any panel`,
    script: 'Script',
    editScript: 'Edit script',
    handSplit: 'Ask agent to split',
    unplaced: (unplacedCount: string | number | null | undefined) => `${unplacedCount} sentences not in any panel`,
    handFill: 'Ask agent to fill in',
    splitTitle: 'Split storyboard · from script',
  },
})
