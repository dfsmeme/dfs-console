import { bilingual } from '@dfs/contracts'

export const referCopy = bilingual({
  zh: {
    shots: (n: number) => `${n} 个镜头`,
    motions: (n: number) => `${n} 条动效`,
    tooLong: '选得太多，一张卡放不下，少选几个再引用',
  },
  en: {
    shots: (n: number) => (n === 1 ? '1 shot' : `${n} shots`),
    motions: (n: number) => (n === 1 ? '1 motion' : `${n} motions`),
    tooLong: 'Too many to fit in one card. Select fewer',
  },
})
