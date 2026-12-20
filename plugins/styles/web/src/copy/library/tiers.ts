import { bilingual } from '@dfs/contracts'

export const tiersCopy = bilingual({
  zh: {
    must: '必守',
    prefer: '倾向',
    reference: '参考',
    tierOf: (tier: string) => `级别：${tier}`,
    mustHint: '必须遵守，偏离前需征得同意',
    preferHint: '默认遵循，与画面描述冲突时以画面描述为准',
    referenceHint: '参考风格，不照搬',
  },
  en: {
    must: 'Must',
    prefer: 'Prefer',
    reference: 'Reference',
    tierOf: (tier: string) => `Tier: ${tier}`,
    mustHint: 'Required. Ask before deviating',
    preferHint: 'Follow by default. The visual description takes precedence',
    referenceHint: 'Use as inspiration without copying',
  },
})
