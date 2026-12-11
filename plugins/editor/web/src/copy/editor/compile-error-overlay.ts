import { bilingual } from '@dfs/contracts'

export const compileErrorCopy = bilingual({
  zh: {
    titleCount: (title: string | number | null | undefined, count: string | number | null | undefined) =>
      `${title}（${count} 处）`,
    compileFailed: '代码编译失败',
    stayed: '预览停留在出错前的代码，修改并保存后自动恢复',
    loadFailed: '代码载入失败，未更新',
  },
  en: {
    titleCount: (title: string | number | null | undefined, count: string | number | null | undefined) =>
      `${title} (${count})`,
    compileFailed: 'Code failed to compile',
    stayed: 'The preview stays on the code before the error and recovers after editing and saving',
    loadFailed: 'Code failed to load, not updated',
  },
})
