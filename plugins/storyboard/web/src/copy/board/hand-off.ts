import { bilingual } from '@dfs/contracts'

export const handOffCopy = bilingual({
  zh: {
    whole: '整份',
    rows: (codes: string) => codes,
    designTooLong: '所选分镜内容过长，请分批交给助手',
    designTitle: (codes: string, count: number) => `设计 · ${codes} · ${count} 个分镜`,
    climbWhole: '爬坡 · 整份分镜',
    climbTitle: (codes: string) => `爬坡 · ${codes}`,
  },
  en: {
    whole: 'whole storyboard',
    rows: (codes: string) => codes,
    designTooLong: 'The selected panels are too long. Send them to the agent in batches',
    designTitle: (codes: string, count: number) => `Design · ${codes} · ${count} panels`,
    climbWhole: 'Climb · whole storyboard',
    climbTitle: (codes: string) => `Climb · ${codes}`,
  },
})
