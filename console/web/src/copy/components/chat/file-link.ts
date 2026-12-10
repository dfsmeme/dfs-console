import { bilingual } from '@dfs/contracts'

export const fileLinkCopy = bilingual({
  zh: {
    copyPathLabel: (hint: string | number | null | undefined) => `${hint}，复制路径`,
    pathCopied: '已复制路径',
    copyFailed: (link: string | number | null | undefined) => `复制失败，路径：${link}`,
  },
  en: {
    copyPathLabel: (hint: string | number | null | undefined) => `${hint}. Copy path`,
    pathCopied: 'Path copied',
    copyFailed: (link: string | number | null | undefined) => `Couldn't copy. Path: ${link}`,
  },
})
