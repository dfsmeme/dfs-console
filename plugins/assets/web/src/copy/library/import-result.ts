import { bilingual } from '@dfs/contracts'

export const importResultCopy = bilingual({
  zh: {
    noExtension: '无扩展名',
    extCount: (ext: string | number | null | undefined, count: string | number | null | undefined) =>
      `${ext} ${count} 个`,
    newCount: (imported: string | number | null | undefined) => `新导入 ${imported} 个`,
    noneNew: '暂无新导入的素材',
    linked: '，已记入这个项目',
    duplicates: (duplicatesCount: string | number | null | undefined, linked: string | number | null | undefined) =>
      `${duplicatesCount} 个与素材库中已有内容相同，未重复存储${linked}`,
    notMedia: (notMediaCount: string | number | null | undefined, notMedia: string | number | null | undefined) =>
      `${notMediaCount} 个不是媒体文件（${notMedia}），已跳过`,
    failedCount: (problemsCount: string | number | null | undefined) => `${problemsCount} 个导入失败`,
    left: (left: string | number | null | undefined) => `还有 ${left} 个未处理`,
    stopped: '已停止',
    doneNew: (imported: string | number | null | undefined) => `导入完成：新导入 ${imported} 个`,
    doneNone: '导入完成：没有新素材',
    failedGroup: (pathsCount: string | number | null | undefined, reason: string | number | null | undefined) =>
      `导入失败 ${pathsCount} 个 · ${reason}`,
    importedGroup: (importedCount: string | number | null | undefined) => `新导入的 ${importedCount} 个`,
    duplicateGroup: (duplicatesCount: string | number | null | undefined) =>
      `重复的 ${duplicatesCount} 个 · 素材库中已有相同内容`,
    notMediaGroup: (notMediaCount: string | number | null | undefined) => `不是媒体文件的 ${notMediaCount} 个`,
    mediaCount: (media: string | number | null | undefined) => `${media} 个媒体文件（含子目录）`,
    noMediaFiles: '没有媒体文件（含子目录）',
    atLeast: (media: string | number | null | undefined) => `至少 ${media} 个媒体文件`,
    noneInFirst: (COUNT_LIMIT: string | number | null | undefined) => `前 ${COUNT_LIMIT} 项中没有媒体文件`,
    largeTitle: '目录较大，确认全部导入？',
    atLeastSize: (files: string | number | null | undefined, itemCount: string | number | null | undefined) =>
      `至少 ${files} 个媒体文件，${itemCount}`,
    aboutSize: (files: string | number | null | undefined, itemCount: string | number | null | undefined) =>
      `约 ${files} 个媒体文件，共 ${itemCount}`,
    copyNote: '将复制到素材库，占用同样大小的空间',
    importAll: '全部导入',
    importAllCount: (files: string | number | null | undefined) => `全部导入（${files} 个）`,
    finding: '正在查找文件…',
    movingWait: '正在更换存储目录，完成后继续导入',
    importing: '正在导入…',
    progress: (
      bytesDone: string | number | null | undefined,
      bytesTotal: string | number | null | undefined,
      processed: string | number | null | undefined,
      found: string | number | null | undefined,
    ) => `已复制 ${bytesDone} / ${bytesTotal} · 已处理 ${processed} / ${found} 个文件`,
    failedWith: (error: string) => `导入失败：${error}`,
    unknownReason: '原因未知',
  },
  en: {
    noExtension: 'no extension',
    extCount: (ext: string | number | null | undefined, count: string | number | null | undefined) =>
      `${ext} × ${count}`,
    newCount: (imported: string | number | null | undefined) => `${imported} newly imported`,
    noneNew: 'No new assets imported',
    linked: ', recorded in this project',
    duplicates: (duplicatesCount: string | number | null | undefined, linked: string | number | null | undefined) =>
      `${duplicatesCount} have the same content as assets already in the library and weren't stored again${linked}`,
    notMedia: (notMediaCount: string | number | null | undefined, notMedia: string | number | null | undefined) =>
      `${notMediaCount} aren't media files (${notMedia}) and were skipped`,
    failedCount: (problemsCount: string | number | null | undefined) => `${problemsCount} couldn't be imported`,
    left: (left: string | number | null | undefined) => `${left} left unprocessed`,
    stopped: 'Stopped',
    doneNew: (imported: string | number | null | undefined) => `Import done: ${imported} newly imported`,
    doneNone: 'Import done: no new assets',
    failedGroup: (pathsCount: string | number | null | undefined, reason: string | number | null | undefined) =>
      `${pathsCount} failed · ${reason}`,
    importedGroup: (importedCount: string | number | null | undefined) => `${importedCount} newly imported`,
    duplicateGroup: (duplicatesCount: string | number | null | undefined) =>
      `${duplicatesCount} duplicates · same content already in the library`,
    notMediaGroup: (notMediaCount: string | number | null | undefined) => `${notMediaCount} not media files`,
    mediaCount: (media: string | number | null | undefined) => `${media} media files (including subfolders)`,
    noMediaFiles: 'No media files (including subfolders)',
    atLeast: (media: string | number | null | undefined) => `At least ${media} media files`,
    noneInFirst: (COUNT_LIMIT: string | number | null | undefined) =>
      `No media files in the first ${COUNT_LIMIT} items`,
    largeTitle: 'This folder is large. Import everything?',
    atLeastSize: (files: string | number | null | undefined, itemCount: string | number | null | undefined) =>
      `At least ${files} media files, ${itemCount}`,
    aboutSize: (files: string | number | null | undefined, itemCount: string | number | null | undefined) =>
      `About ${files} media files, ${itemCount} in total`,
    copyNote: "They'll be copied into the asset library and take the same amount of space",
    importAll: 'Import all',
    importAllCount: (files: string | number | null | undefined) => `Import all (${files})`,
    finding: 'Finding files…',
    movingWait: "The storage folder is being changed. Import continues when it's done",
    importing: 'Importing…',
    progress: (
      bytesDone: string | number | null | undefined,
      bytesTotal: string | number | null | undefined,
      processed: string | number | null | undefined,
      found: string | number | null | undefined,
    ) => `Copied ${bytesDone} / ${bytesTotal} · processed ${processed} / ${found} files`,
    failedWith: (error: string) => `Import failed: ${error}`,
    unknownReason: 'unknown reason',
  },
})
