import { bilingual } from '@dfs/contracts'

export const pairCopy = bilingual({
  zh: {
    moved: (moved: string | number | null | undefined) => `挪到新目录：${moved}`,
    header: '新的配对链接，10 分钟内有效，只能用一次：',
  },
  en: {
    moved: (moved: string | number | null | undefined) => `Moved to a new folder: ${moved}`,
    header: 'New pairing link, valid for 10 minutes and usable once:',
  },
})
