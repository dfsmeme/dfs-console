import { bilingual } from '@dfs/contracts'

export const storageCopy = bilingual({
  zh: {
    fixedStorage: '联调实例只能使用自己的存储目录',
    moving: '正在更换存储目录，请等待完成后再修改',
    inConsoleRepo: (repo: string | number | null | undefined) => `位于工作台仓库内（${repo}），请选择仓库外的目录`,
    inVideoRepo: (videoRepo: string | number | null | undefined) => `位于视频项目 ${videoRepo} 内，请选择它以外的目录`,
    inCurrent: (current: string | number | null | undefined) => `位于当前存储目录 ${current} 内，请选择与其无关的目录`,
    containsCurrent: (current: string | number | null | undefined) =>
      `包含当前存储目录 ${current}，请选择与其无关的目录`,
    mkdirFailed: (error: string | number | null | undefined, dir: string | number | null | undefined) =>
      `无法创建目录（${error}）：${dir}`,
    noWrite: (dir: string | number | null | undefined) => `无法写入目录（没有权限）：${dir}`,
    notEmpty: (value: string | number | null | undefined) =>
      `新目录中已有非空的 ${value}，请选择空目录或先移走这些文件`,
    noSpace: (free: string | number | null | undefined, needed: string | number | null | undefined) =>
      `新目录所在磁盘剩余 ${free}，需迁移的文件共 ${needed}`,
    moveError: '更换存储目录失败：',
    notStopped: (name: string | number | null | undefined, reason: string | number | null | undefined) =>
      `${name}未停止写入（${reason}）`,
    separator: '、',
    moveFailed: (names: string | number | null | undefined) => `迁移失败：${names}`,
    unchanged: (error: string | number | null | undefined, from: string | number | null | undefined) =>
      `${error}，原文件未改动，仍在 ${from}`,
    movedBack: (target: string | number | null | undefined, source: string | number | null | undefined) =>
      `已将 ${target} 移回 ${source}`,
    removedPartial: (target: string | number | null | undefined) => `已删除未迁移完成的 ${target}`,
    cleanupFailed: (target: string | number | null | undefined, error: string | number | null | undefined) =>
      `清理 ${target} 失败：${error}`,
    unreadable: (value: string | number | null | undefined, reason: string | number | null | undefined) =>
      `存的存储目录读不出来：${value}（${reason}）`,
    notDir: '不是目录',
    notFullPath: '不是这台电脑上的完整路径',
    noReply: '没有回应',
    task: (plugin: string | number | null | undefined, label: string | number | null | undefined) =>
      `${plugin}：${label}`,
    noOld: '没有这份旧文件的记录',
    oldIsCurrent: '这个目录现在就是存储目录，没有删',
  },
  en: {
    fixedStorage: 'A development instance can only use its own storage folder.',
    moving: 'The storage folder is being moved. Wait for it to finish before changing it',
    inConsoleRepo: (repo: string | number | null | undefined) =>
      `It's inside the console repository (${repo}). Choose a folder outside it`,
    inVideoRepo: (videoRepo: string | number | null | undefined) =>
      `It's inside the video repo ${videoRepo}. Choose a folder outside it`,
    inCurrent: (current: string | number | null | undefined) =>
      `It's inside the current storage folder ${current}. Choose an unrelated folder`,
    containsCurrent: (current: string | number | null | undefined) =>
      `It contains the current storage folder ${current}. Choose an unrelated folder`,
    mkdirFailed: (error: string | number | null | undefined, dir: string | number | null | undefined) =>
      `Can't create the folder (${error}): ${dir}`,
    noWrite: (dir: string | number | null | undefined) => `Can't write to the folder (permission denied): ${dir}`,
    notEmpty: (value: string | number | null | undefined) =>
      `The new folder already has non-empty ${value}. Choose an empty folder or move those files away first`,
    noSpace: (free: string | number | null | undefined, needed: string | number | null | undefined) =>
      `The disk of the new folder has ${free} free, but the files to move total ${needed}`,
    moveError: 'Failed to move the storage folder:',
    notStopped: (name: string | number | null | undefined, reason: string | number | null | undefined) =>
      `${name} didn't stop writing (${reason})`,
    separator: ', ',
    moveFailed: (names: string | number | null | undefined) => `Move failed: ${names}`,
    unchanged: (error: string | number | null | undefined, from: string | number | null | undefined) =>
      `${error}. The original files are unchanged and still in ${from}`,
    movedBack: (target: string | number | null | undefined, source: string | number | null | undefined) =>
      `Moved ${target} back to ${source}`,
    removedPartial: (target: string | number | null | undefined) => `Deleted the partly moved ${target}`,
    cleanupFailed: (target: string | number | null | undefined, error: string | number | null | undefined) =>
      `Failed to clean up ${target}: ${error}`,
    unreadable: (value: string | number | null | undefined, reason: string | number | null | undefined) =>
      `Can't read the saved storage folder: ${value} (${reason})`,
    notDir: 'not a folder',
    notFullPath: 'not a full path on this computer',
    noReply: 'no response',
    task: (plugin: string | number | null | undefined, label: string | number | null | undefined) =>
      `${plugin}: ${label}`,
    noOld: 'No record of these old files',
    oldIsCurrent: 'This folder is the storage folder now, so nothing was deleted',
  },
})
