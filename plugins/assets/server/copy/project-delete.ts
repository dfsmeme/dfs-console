import { bilingual } from '@dfs/contracts'

export const projectDeleteCopy = bilingual({
  zh: {
    unverifiedSource:
      '无法核实这个项目早先使用的原位置素材。请把原件放回原路径并重开。内容已变时，请在原位置重新添加，全部转托管时确认这是原目录。删除前请把原件移出项目目录。',
    linkedSource: '项目目录内有原位置素材，或无法核对目录范围。请先确认路径，把需保留的外部原件移出项目目录。',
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
    unverifiedSource:
      'The original folder for this project could not be verified. Restore the originals to their original paths and reopen. If the files changed, link the folder again in place and confirm it is the original folder when archiving all files. Move the originals outside the project before deleting it.',
    linkedSource:
      'This project contains external originals or its folder could not be checked. Check the path and move external originals out of the project folder first.',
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
