import { bilingual } from '@dfs/contracts'

export const projectsCopy = bilingual({
  zh: {
    isolated: (root: string) => `联调实例只能打开此目录下的工程副本：${root}`,
    badFile: (projectFile: string | number | null | undefined) => `${projectFile} 格式无效，请修复或删除`,
    missing: (shown: string | number | null | undefined) => `目录不存在：${shown}`,
    idMismatch: (shown: string | number | null | undefined) => `目录中的项目 ID 不匹配：${shown}`,
    homeDir: '家目录及其上级目录不能作为项目',
    unreadable: (value: string | number | null | undefined, dir: string | number | null | undefined) =>
      `无法读取目录（${value}）：${dir}`,
    notDir: (real: string | number | null | undefined) => `不是目录：${real}`,
    homeLine: (homeDirText: string | number | null | undefined, dir: string | number | null | undefined) =>
      `${homeDirText}：${dir}`,
    duplicateId: (dir: string | number | null | undefined, projectFile: string | number | null | undefined) =>
      `项目 ID 与 ${dir} 重复（可能是复制的项目），删除 ${projectFile} 后再添加`,
    notListed: '项目不在列表中',
    addFirst: '项目不在列表中，请先添加',
    cantOpen: (problem: string | number | null | undefined) => `无法打开项目：${problem}，如已移动请从新位置重新添加`,
    unknownReason: '原因未知',
  },
  en: {
    isolated: (root: string) => `This development instance can only open project copies under ${root}`,
    badFile: (projectFile: string | number | null | undefined) => `${projectFile} is invalid. Fix or delete it`,
    missing: (shown: string | number | null | undefined) => `Folder not found: ${shown}`,
    idMismatch: (shown: string | number | null | undefined) => `The project ID in the folder doesn't match: ${shown}`,
    homeDir: "The home folder and folders above it can't be projects",
    unreadable: (value: string | number | null | undefined, dir: string | number | null | undefined) =>
      `Can't read the folder (${value}): ${dir}`,
    notDir: (real: string | number | null | undefined) => `Not a folder: ${real}`,
    homeLine: (homeDirText: string | number | null | undefined, dir: string | number | null | undefined) =>
      `${homeDirText}: ${dir}`,
    duplicateId: (dir: string | number | null | undefined, projectFile: string | number | null | undefined) =>
      `The project ID duplicates ${dir} (possibly a copied project). Delete ${projectFile}, then add it again`,
    notListed: "The project isn't in the list",
    addFirst: "The project isn't in the list. Add it first",
    cantOpen: (problem: string | number | null | undefined) =>
      `Can't open the project: ${problem}. If it moved, add it again from the new location`,
    unknownReason: 'unknown reason',
  },
})
