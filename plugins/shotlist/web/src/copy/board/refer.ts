import { bilingual } from '@dfs/contracts'

export const referCopy = bilingual({
  zh: {
    shots: (n: number) => `${n} 个镜头`,
    motions: (n: number) => `${n} 条动效`,
    tooLong: '所选内容超出单张卡片的容量，减少选择后重试',
  },
  en: {
    shots: (n: number) => (n === 1 ? '1 shot' : `${n} shots`),
    motions: (n: number) => (n === 1 ? '1 motion' : `${n} motions`),
    tooLong: 'Too much content for one card. Select fewer items and retry',
  },
})
