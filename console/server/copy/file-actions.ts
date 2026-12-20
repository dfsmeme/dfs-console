import { bilingual } from '@dfs/contracts'

export const fileActionsCopy = bilingual({
  zh: {
    badRequest: '请求格式不正确',
    unknown: '菜单项不存在',
    notReady: (name: string) => `“${name}”未响应，稍后重试`,
  },
  en: {
    badRequest: 'Invalid request',
    unknown: 'No such menu item',
    notReady: (name: string) => `${name} did not respond. Try again later`,
  },
})
