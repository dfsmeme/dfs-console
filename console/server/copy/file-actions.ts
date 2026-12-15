import { bilingual } from '@dfs/contracts'

export const fileActionsCopy = bilingual({
  zh: {
    badRequest: '请求格式不正确',
    unknown: '没有这个菜单项',
    notReady: (name: string) => `“${name}”没有回应，稍后再试`,
  },
  en: {
    badRequest: 'Invalid request',
    unknown: 'No such menu item',
    notReady: (name: string) => `${name} did not respond. Try again later`,
  },
})
