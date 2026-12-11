import { bilingual } from '@dfs/contracts'

export const browseCopy = bilingual({
  zh: {
    unreadable: (value: string | number | null | undefined, home: string | number | null | undefined) =>
      `无法读取目录（${value}）：${home}`,
    notDir: (home: string | number | null | undefined) => `不是目录：${home}`,
    missing: (home: string | number | null | undefined) => `目录不存在：${home}`,
    unknownReason: '原因未知',
  },
  en: {
    unreadable: (value: string | number | null | undefined, home: string | number | null | undefined) =>
      `Can't read the folder (${value}): ${home}`,
    notDir: (home: string | number | null | undefined) => `Not a folder: ${home}`,
    missing: (home: string | number | null | undefined) => `Folder not found: ${home}`,
    unknownReason: 'unknown reason',
  },
})
