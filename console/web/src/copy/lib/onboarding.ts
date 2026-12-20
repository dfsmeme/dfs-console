import { bilingual } from '@dfs/contracts'

export const onboardingCopy = bilingual({
  zh: {
    allSet: '必需程序已安装',
    missing: (missingCount: number, value: string) => `缺少 ${missingCount} 项：${value}`,
  },
  en: {
    allSet: 'All required items installed',
    missing: (missingCount: number, value: string) =>
      `${missingCount} required ${missingCount === 1 ? 'item is' : 'items are'} missing: ${value}`,
  },
})
