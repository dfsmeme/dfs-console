import { bilingual } from '@dfs/contracts'

export const browseCopy = bilingual({
  zh: {
    notDir: (dir: string | number | null | undefined) => `不是目录：${dir}`,
    dirMissing: (dir: string | number | null | undefined) => `目录不存在：${dir}`,
    dirReadFailed: (code: string | number | null | undefined, dir: string | number | null | undefined) =>
      `目录读取失败（${code}）：${dir}`,
    unknownReason: '原因未知',
  },
  en: {
    notDir: (dir: string | number | null | undefined) => `Not a folder: ${dir}`,
    dirMissing: (dir: string | number | null | undefined) => `Folder not found: ${dir}`,
    dirReadFailed: (code: string | number | null | undefined, dir: string | number | null | undefined) =>
      `Couldn't read the folder (${code}): ${dir}`,
    unknownReason: 'unknown reason',
  },
})
