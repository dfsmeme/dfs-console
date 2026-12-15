import { bilingual } from '@dfs/contracts'

export const itemsCopy = bilingual({
  zh: {
    file: '文件',
    badRequest: '请求格式不正确',
    notBookmarkable: '这样内容不能加书签',
    gone: '这项内容已不存在',
    notReady: (name: string) => `“${name}”没有启动，稍后再试`,
    full: (limit: number) => `一个项目最多 ${limit} 条书签`,
  },
  en: {
    file: 'File',
    badRequest: 'Invalid request',
    notBookmarkable: 'This item cannot be bookmarked',
    gone: 'This item no longer exists',
    notReady: (name: string) => `${name} is not running. Try again later`,
    full: (limit: number) => `A project can have up to ${limit} bookmarks`,
  },
})
