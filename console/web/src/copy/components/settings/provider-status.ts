import { bilingual } from '@dfs/contracts'

export const providerStatusCopy = bilingual({
  zh: {
    checking: '正在检查…',
    disabled: '已停用',
    notInstalled: '未安装',
    signedOut: '未登录',
    needsAction: '需处理',
    preparing: '准备中',
    signedInPlan: (plan: string | number | null | undefined) => `已登录 · ${plan}`,
    signedIn: '已登录',
  },
  en: {
    checking: 'Checking…',
    disabled: 'Turned off',
    notInstalled: 'Not installed',
    signedOut: 'Not signed in',
    needsAction: 'Needs attention',
    preparing: 'Getting ready',
    signedInPlan: (plan: string | number | null | undefined) => `Signed in · ${plan}`,
    signedIn: 'Signed in',
  },
})
