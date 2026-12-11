import { bilingual } from '@dfs/contracts'

export const packageDialogCopy = bilingual({
  zh: {
    importFailed: (message: string | number | null | undefined) => `导入失败：${message}`,
    importFailedWhy: (error: string | number | null | undefined) => `导入失败：${error}`,
    handed: '已交给助手整理新版本',
    handedTitle: '新版本已交给助手整理',
    title: '导入新版本',
    skipped: (skippedCount: string | number | null | undefined) => `原件跳过 ${skippedCount} 个条目：`,
    done: '完成',
    cancel: '取消',
    import: '导入',
  },
  en: {
    importFailed: (message: string | number | null | undefined) => `Couldn't import: ${message}`,
    importFailedWhy: (error: string | number | null | undefined) => `Couldn't import: ${error}`,
    handed: 'New version sent to agent to curate',
    handedTitle: 'New version sent to agent to curate',
    title: 'Import new version',
    skipped: (skippedCount: string | number | null | undefined) => `Skipped ${skippedCount} items in the originals: `,
    done: 'Done',
    cancel: 'Cancel',
    import: 'Import',
  },
})
