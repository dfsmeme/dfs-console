import { bilingual } from '@dfs/contracts'

export const tiersCopy = bilingual({
  zh: {
    must: '必守',
    prefer: '倾向',
    reference: '参考',
    tierOf: (tier: string) => `级别：${tier}`,
    mustHint: '要守，偏离先问',
    preferHint: '默认这样，画面描述要别的时让',
    referenceHint: '学气质，不照抄',
  },
  en: {
    must: 'Must',
    prefer: 'Prefer',
    reference: 'Reference',
    tierOf: (tier: string) => `Tier: ${tier}`,
    mustHint: 'Keep; ask before departing',
    preferHint: 'Default; gives way to the visual description',
    referenceHint: 'Learn the feel, don’t copy',
  },
})
