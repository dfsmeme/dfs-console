import { bilingual } from '@dfs/contracts'

export const providerStatusCopy = bilingual({
  zh: {
    unverified: '发送消息时确认登录状态和模型',
    testLogin: '测试登录（仅本地）',
    checking: '正在检查…',
    disabled: '已停用',
    notInstalled: '未安装',
    signedOut: '未登录',
    needsAction: '需处理',
    preparing: '正在准备…',
    signedInPlan: (plan: string | number | null | undefined) => `已登录 · ${plan}`,
    signedIn: '已登录',
  },
  en: {
    unverified: 'Sign-in and models are checked when sending a message',
    testLogin: 'Test sign-in (local only)',
    checking: 'Checking…',
    disabled: 'Disabled',
    notInstalled: 'Not installed',
    signedOut: 'Not signed in',
    needsAction: 'Needs attention',
    preparing: 'Preparing…',
    signedInPlan: (plan: string | number | null | undefined) => `Signed in · ${plan}`,
    signedIn: 'Signed in',
  },
})
