import { bilingual } from '@dfs/contracts'

export const onboardingCopy = bilingual({
  zh: {
    allSet: '必需的都装好了，可以开始用',
    missing: (missingCount: number, value: string) => `还缺 ${missingCount} 项：${value}`,
  },
  en: {
    allSet: "Everything required is installed. You're ready to go",
    missing: (missingCount: number, value: string) =>
      `${missingCount} required ${missingCount === 1 ? 'item is' : 'items are'} missing: ${value}`,
  },
})
