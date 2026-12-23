import { bilingual } from '@dfs/contracts'

export const feedbackCopy = bilingual({
  zh: {
    target: '意见写给',
    whole: '整份',
    current: (code: string) => `当前 ${code}`,
    picked: (count: number) => `已选 ${count} 个`,
    placeholder: '写修改意见，回车加进意见清单',
    save: '加进意见清单',
  },
  en: {
    target: 'Feedback on',
    whole: 'Whole storyboard',
    current: (code: string) => `Current ${code}`,
    picked: (count: number) => `Selected ${count}`,
    placeholder: 'Write feedback, press Enter to add it to the note list',
    save: 'Add to note list',
  },
})
