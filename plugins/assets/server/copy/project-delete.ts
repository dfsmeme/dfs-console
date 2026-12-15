import { bilingual } from '@dfs/contracts'

export const projectDeleteCopy = bilingual({
  zh: {
    movingBlocked: '正在更换素材的存储目录，完成后再删除',
    importing: '正在向这个项目导入素材，需等待导入完成或先取消',
    collecting: '正在把这个项目的文件加入素材库，需等待完成或先停止',
    uploadFinishing: '有上传即将完成，稍后再删除',
    removeSummary: (removeCount: string | number | null | undefined, bytes: string | number | null | undefined) =>
      `素材 ${removeCount} 个，${bytes}`,
    sharedSummary: (sharedCount: string | number | null | undefined) => `素材 ${sharedCount} 个，其他项目仍在使用`,
    unsureSummary: (count: number, names: string) => `素材 ${count} 个，未查到是否在用：${names}`,
    movingStorage: '正在更换存储目录',
    deleteFailed: (name: string | number | null | undefined, reason: string | number | null | undefined) =>
      `素材「${name}」删除失败（${reason}）`,
    usedBy: (names: string) => `${names} 正在使用`,
    broughtBy: (names: string) => `${names} 也上传过`,
  },
  en: {
    movingBlocked: 'The asset storage folder is being changed. Delete after it finishes',
    importing: 'Assets are being imported into this project. Wait for the import to finish or cancel it first',
    collecting: "This project's files are being added to the asset library. Wait until it finishes or stop it first",
    uploadFinishing: 'An upload is about to finish. Delete in a moment',
    removeSummary: (removeCount: string | number | null | undefined, bytes: string | number | null | undefined) =>
      `${removeCount} assets, ${bytes}`,
    sharedSummary: (sharedCount: string | number | null | undefined) =>
      `${sharedCount} assets still used by other projects`,
    unsureSummary: (count: number, names: string) => `${count} assets, use not checked in ${names}`,
    movingStorage: 'The storage folder is being changed',
    deleteFailed: (name: string | number | null | undefined, reason: string | number | null | undefined) =>
      `Couldn't delete asset “${name}” (${reason})`,
    usedBy: (names: string) => `Used by ${names}`,
    broughtBy: (names: string) => `Also uploaded by ${names}`,
  },
})
