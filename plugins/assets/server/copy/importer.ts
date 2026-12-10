import { bilingual } from '@dfs/contracts'

export const importerCopy = bilingual({
  zh: {
    importRunning: '已有导入正在进行，需等待完成或先停止',
    noPermission: '没有权限',
    fileMissing: '文件不存在',
    isDir: '是目录',
    dirReadFailed: (error: string | number | null | undefined) => `目录读取失败：${error}`,
    readFailed: (error: string | number | null | undefined) => `读取失败：${error}`,
    symlinkSkipped: '软链接，已跳过',
    needAbsolute: '需为绝对路径',
    cantImportStorage: '不能导入素材库的存储目录',
    containsStorage: (storageRoot: string | number | null | undefined) =>
      `这个目录包含素材库的存储目录（${storageRoot}），需选择其中其他目录`,
    notDir: (root: string | number | null | undefined) => `不是目录：${root}`,
    dirOpenFailed: (error: string | number | null | undefined, root: string | number | null | undefined) =>
      `目录打开失败（${error}）：${root}`,
    largeDir: '目录较大，需确认后导入',
    probeFailed: '媒体信息读取失败：文件损坏或格式无法识别',
    duplicate: (name: string | number | null | undefined) => `重复：与素材库中的「${name}」内容相同`,
    notMedia: (ext: string) => `不是媒体文件（${ext}）`,
    noExtension: '无扩展名',
  },
  en: {
    importRunning: 'An import is already running. Wait for it to finish or stop it first',
    noPermission: 'Permission denied',
    fileMissing: 'File not found',
    isDir: 'Is a folder',
    dirReadFailed: (error: string | number | null | undefined) => `Couldn't read the folder: ${error}`,
    readFailed: (error: string | number | null | undefined) => `Couldn't read: ${error}`,
    symlinkSkipped: 'Symbolic link, skipped',
    needAbsolute: 'Use an absolute path',
    cantImportStorage: "Can't import the asset library's storage folder",
    containsStorage: (storageRoot: string | number | null | undefined) =>
      `This folder contains the asset library's storage folder (${storageRoot}). Choose another folder inside it`,
    notDir: (root: string | number | null | undefined) => `Not a folder: ${root}`,
    dirOpenFailed: (error: string | number | null | undefined, root: string | number | null | undefined) =>
      `Couldn't open the folder (${error}): ${root}`,
    largeDir: 'This folder is large. Confirm before importing',
    probeFailed: "Couldn't read media info: the file is damaged or the format isn't recognized",
    duplicate: (name: string | number | null | undefined) => `Duplicate: same content as “${name}” in the library`,
    notMedia: (ext: string) => `Not a media file (${ext})`,
    noExtension: 'no extension',
  },
})
