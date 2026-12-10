import { bilingual } from '@dfs/contracts'

export const projectDeleteCopy = bilingual({
  zh: {
    movingBlocked: '正在更换素材的存储目录，完成后再删除',
    importing: '正在向这个工程导入素材，需等待导入完成或先取消',
    uploadFinishing: '有上传即将完成，稍后再删除',
    removeSummary: (removeCount: string | number | null | undefined, bytes: string | number | null | undefined) =>
      `素材 ${removeCount} 个，${bytes}`,
    sharedSummary: (sharedCount: string | number | null | undefined) => `素材 ${sharedCount} 个，其他工程仍在使用`,
    movingStorage: '正在更换存储目录',
    deleteFailed: (name: string | number | null | undefined, reason: string | number | null | undefined) =>
      `素材「${name}」删除失败（${reason}）`,
    usedBy: (names: string) => `${names} 正在使用`,
    broughtBy: (names: string) => `${names} 也上传过`,
  },
  en: {
    movingBlocked: 'The asset storage folder is being changed. Delete after it finishes',
    importing: 'Assets are being imported into this project. Wait for the import to finish or cancel it first',
    uploadFinishing: 'An upload is about to finish. Delete in a moment',
    removeSummary: (removeCount: string | number | null | undefined, bytes: string | number | null | undefined) =>
      `${removeCount} assets, ${bytes}`,
    sharedSummary: (sharedCount: string | number | null | undefined) =>
      `${sharedCount} assets still used by other projects`,
    movingStorage: 'The storage folder is being changed',
    deleteFailed: (name: string | number | null | undefined, reason: string | number | null | undefined) =>
      `Couldn't delete asset “${name}” (${reason})`,
    usedBy: (names: string) => `Used by ${names}`,
    broughtBy: (names: string) => `Also uploaded by ${names}`,
  },
})
