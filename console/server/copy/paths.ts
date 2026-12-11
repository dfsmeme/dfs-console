import { bilingual } from '@dfs/contracts'

export const pathsCopy = bilingual({
  zh: {
    notAbsolute: '需填写绝对路径（以 / 或 ~ 开头）',
    notDir: (shown: string | number | null | undefined) => `不是目录：${shown}`,
    missing: (shown: string | number | null | undefined) => `目录不存在：${shown}`,
    unreadable: (value: string | number | null | undefined, shown: string | number | null | undefined) =>
      `无法读取目录（${value}）：${shown}`,
    noRead: (shown: string | number | null | undefined) => `无法读取目录（没有权限）：${shown}`,
    noWrite: (shown: string | number | null | undefined) => `无法写入目录（没有权限）：${shown}`,
    unknownReason: '原因未知',
  },
  en: {
    notAbsolute: 'Enter an absolute path (starting with / or ~)',
    notDir: (shown: string | number | null | undefined) => `Not a folder: ${shown}`,
    missing: (shown: string | number | null | undefined) => `Folder not found: ${shown}`,
    unreadable: (value: string | number | null | undefined, shown: string | number | null | undefined) =>
      `Can't read the folder (${value}): ${shown}`,
    noRead: (shown: string | number | null | undefined) => `Can't read the folder (permission denied): ${shown}`,
    noWrite: (shown: string | number | null | undefined) => `Can't write to the folder (permission denied): ${shown}`,
    unknownReason: 'unknown reason',
  },
})
