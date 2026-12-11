import { bilingual } from '@dfs/contracts'

export const folderCopy = bilingual({
  zh: {
    gitInternal: 'git 仓库的内部文件',
    needFullPath: (hint: string | number | null | undefined) => `要写工作台所在电脑上的完整路径（${hint}）`,
    needPath: '要写文件夹的路径',
    unreadable: (message: string | number | null | undefined) => `读取失败：${message}`,
    tooManyEntries: (entries: string | number | null | undefined) => `条目超过 ${entries} 个`,
    tooLarge: (_000_000_000: string | number | null | undefined) => `加起来超过 ${_000_000_000} GB`,
    notFolder: (dir: string | number | null | undefined) => `${dir} 不是文件夹`,
    noFolder: (dir: string | number | null | undefined) => `找不到文件夹 ${dir}`,
  },
  en: {
    gitInternal: 'Internal git file',
    needFullPath: (hint: string | number | null | undefined) =>
      `Write the full path on the computer running the console (${hint})`,
    needPath: 'Write the folder path',
    unreadable: (message: string | number | null | undefined) => `Can't read it: ${message}`,
    tooManyEntries: (entries: string | number | null | undefined) => `More than ${entries} entries`,
    tooLarge: (_000_000_000: string | number | null | undefined) => `More than ${_000_000_000} GB in total`,
    notFolder: (dir: string | number | null | undefined) => `${dir} isn't a folder`,
    noFolder: (dir: string | number | null | undefined) => `Folder ${dir} not found`,
  },
})
