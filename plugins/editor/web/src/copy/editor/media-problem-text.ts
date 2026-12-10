import { bilingual } from '@dfs/contracts'

export const mediaProblemTextCopy = bilingual({
  zh: {
    notFound: (path: string | number | null | undefined) =>
      `未找到 ${path}：工程的 public 中不存在此文件，可能已删除或重命名`,
    cantPlay: (path: string, detail: string) => `无法播放 ${path}：${detail || '浏览器无法读取此文件'}`,
  },
  en: {
    notFound: (path: string | number | null | undefined) =>
      `${path} not found: the file isn't in the project's public folder. It may have been deleted or renamed`,
    cantPlay: (path: string, detail: string) => `Can't play ${path}: ${detail || "the browser can't read this file"}`,
  },
})
