import { bilingual } from '@dfs/contracts'

export const dialogsCopy = bilingual({
  zh: {
    revertTitle: (n: number) => `退回到第 ${n} 版？`,
    revertBody: (n: number, next: number) => `第 ${n} 版的内容将存为第 ${next} 版，之后的各版仍保留`,
    cancel: '取消',
    revert: '退回',
    unsavedTitle: '改动未保存',
    unsavedBody: '离开后未保存的改动将丢失',
    back: '返回',
    discardChanges: '放弃修改',
  },
  en: {
    revertTitle: (n: number) => `Revert to version ${n}?`,
    revertBody: (n: number, next: number) =>
      `Version ${n}'s content will be saved as version ${next}. Later versions are kept`,
    cancel: 'Cancel',
    revert: 'Revert',
    unsavedTitle: 'Unsaved changes',
    unsavedBody: 'Unsaved changes will be lost on leaving',
    back: 'Back',
    discardChanges: 'Discard changes',
  },
})
