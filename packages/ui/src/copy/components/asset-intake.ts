import { bilingual } from '@dfs/contracts'
export const assetIntakeCopy = bilingual({
  zh: {
    count: (n: number) => `${n} 个文件`,
    available: '关联后可在项目中选用，首次使用时才添加到工程',
    skipped: '已忽略',
    loose: '当前目录的文件',
    empty: '没有可添加的文件',
    folder: '添加文件夹',
    storage: '保管方式',
    limited: '无法持续读取原路径，只能上传副本，保留原文件',
    external: '保留在原位置',
    managed: '复制到素材库',
    read: '只读跟踪所选范围。首次使用时，素材库会保存并核验独立副本，占用相应空间',
    copy: (bytes: string) => `复制到素材库最多占用 ${bytes}。相同内容复用已有副本，保留原文件`,
  },
  en: {
    count: (n: number) => `${n} ${n === 1 ? 'file' : 'files'}`,
    available: 'Linked assets are available for selection. Files are added to the project on first use',
    skipped: 'Skipped',
    loose: 'Files at this level',
    empty: 'No files to add',
    folder: 'Add folder',
    storage: 'Storage',
    limited: 'Ongoing access is unavailable. Only copies can be uploaded. Original files are preserved',
    external: 'Keep in place',
    managed: 'Copy to library',
    read: 'Read-only tracking for this selection. On first use, the library stores and verifies a separate copy, which takes additional space',
    copy: (bytes: string) =>
      `Library copies use up to ${bytes}. Identical files share a copy. Original files are preserved`,
  },
})
