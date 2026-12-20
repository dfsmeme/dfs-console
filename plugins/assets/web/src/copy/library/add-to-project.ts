import { bilingual } from '@dfs/contracts'

export const addToProjectCopy = bilingual({
  zh: {
    badPath: '路径无效：需相对项目目录，不含 ..，不在 .dfs/ 或 .git/ 下',
    pathTaken: '工程中已有这个路径',
    pulling: '正在拉取到项目…',
    pulled: '已拉取到项目',
    pulledNote: '素材库与这个项目不在同一磁盘，将多占一份空间',
    referencesHint: (REFERENCES_DIR: string | number | null | undefined) => `${REFERENCES_DIR}/（原始素材）`,
    addedTo: (projectName: string | number | null | undefined) => `已加入 ${projectName}`,
    addedHere: '已加入这个项目',
    fileKept: (path: string) => `文件属于外部来源、已改动或无法核实，留在 ${path}`,
    alreadyIn: (projectName: string | number | null | undefined) => `${projectName} 的素材清单中已有这个素材`,
    alreadyHere: '这个项目的素材清单中已有这个素材',
    unknownReason: '原因未知',
    pulledWithNote: (PULLED_NOTE: string | number | null | undefined) => `${PULLED_NOTE}，多占一份空间`,
    pullFailed: (error: string | number | null | undefined) => `拉取失败：${error}`,
    takenQuestion: (path: string) => `工程中已有 ${path}`,
    addedCount: (addedCount: string | number | null | undefined) => `已加入 ${addedCount} 个`,
    skippedCount: (skipped: string | number | null | undefined) => `${skipped} 个已在素材清单中，已跳过`,
    failedCount: (failedCount: string | number | null | undefined) => `${failedCount} 个加入失败`,
    sep: '，',
    folderAllThere: (folder: string | number | null | undefined, members: string | number | null | undefined) =>
      `文件夹「${folder}」的 ${members} 个已全部在素材清单中`,
    batchQuestion: (count: string | number | null | undefined) =>
      `references/ 中已有 ${count} 个同名文件，全部替换还是全部另存为"名字 (2)"？`,
  },
  en: {
    badPath: 'Invalid path: it must be relative to the project folder, without .., and not under .dfs/ or .git/',
    pathTaken: 'This path already exists in the project',
    pulling: 'Pulling into the project…',
    pulled: 'Pulled into the project',
    pulledNote: 'The asset library and this project are on different disks, so this takes extra space',
    referencesHint: (REFERENCES_DIR: string | number | null | undefined) => `${REFERENCES_DIR}/ (original assets)`,
    addedTo: (projectName: string | number | null | undefined) => `Added to ${projectName}`,
    fileKept: (path: string) => `The file is external, modified, or could not be verified. It stays at ${path}`,
    addedHere: 'Added to this project',
    alreadyIn: (projectName: string | number | null | undefined) =>
      `This asset is already in ${projectName}'s asset list`,
    alreadyHere: "This asset is already in this project's asset list",
    unknownReason: 'unknown reason',
    pulledWithNote: (PULLED_NOTE: string | number | null | undefined) => `${PULLED_NOTE}, taking extra space`,
    pullFailed: (error: string | number | null | undefined) => `Couldn't pull: ${error}`,
    takenQuestion: (path: string) => `${path} already exists in the project`,
    addedCount: (addedCount: string | number | null | undefined) => `Added ${addedCount}`,
    skippedCount: (skipped: string | number | null | undefined) => `${skipped} already in the asset list, skipped`,
    failedCount: (failedCount: string | number | null | undefined) => `${failedCount} couldn't be added`,
    sep: ', ',
    folderAllThere: (folder: string | number | null | undefined, members: string | number | null | undefined) =>
      `All ${members} in folder “${folder}” are already in the asset list`,
    batchQuestion: (count: string | number | null | undefined) =>
      `${count} files with the same names already exist in references/. Replace all or save all as "name (2)"?`,
  },
})
