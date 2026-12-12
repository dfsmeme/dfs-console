import { bilingual } from '@dfs/contracts'

export const needsYouCopy = bilingual({
  zh: {
    done: '做完了',
    doneWith: (lead: string) => `做完了 · ${lead}`,
  },
  en: {
    done: 'Done',
    doneWith: (lead: string) => `Done · ${lead}`,
  },
})
