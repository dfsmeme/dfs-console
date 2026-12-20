import { bilingual } from '@dfs/contracts'

export const composerCardsCopy = bilingual({
  zh: {
    screenshot: (value: string | number | null | undefined) => `第 ${value} 张截图`,
    removeCard: '移除卡片',
    cardsLabel: (count: number) => `输入框上方的 ${count} 张交接卡片`,
  },
  en: {
    screenshot: (value: string | number | null | undefined) => `Screenshot ${value}`,
    removeCard: 'Remove card',
    cardsLabel: (count: number) => `${count} handoff ${count === 1 ? 'card' : 'cards'} above the input`,
  },
})
