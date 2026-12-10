import { bilingual } from '@dfs/contracts'

export const handOffCopy = bilingual({
  zh: {
    rows: (numbers: string) => `第 ${numbers} 条`,
    shots: (numbers: string) => `镜头 ${numbers}`,
    and: '和',
    commentsGone: '意见中的分镜或镜头已删除，请先删除这条意见',
    commentsTooLong: '暂存的意见过长，请分批填入',
    commentsTitle: (first: string, count: number) => `分镜意见 · ${first} · ${count} 条`,
    designTooLong: '所选分镜内容过长，请分批交给助手',
    designTitle: (names: string, count: number) => `设计 · 第 ${names} 条 · ${count} 条`,
    climbWhole: '爬坡 · 整份分镜',
    climbTitle: (numbers: string) => `爬坡 · 第 ${numbers} 条`,
  },
  en: {
    rows: (numbers: string) => `Panel ${numbers}`,
    shots: (numbers: string) => `Shot ${numbers}`,
    and: ' and ',
    commentsGone: 'A panel or shot in the notes was deleted. Delete that note first',
    commentsTooLong: 'The saved notes are too long. Send them in batches',
    commentsTitle: (first: string, count: number) => `Storyboard notes · ${first} · ${count}`,
    designTooLong: 'The selected panels are too long. Hand them to the agent in batches',
    designTitle: (names: string, count: number) => `Design · panel ${names} · ${count}`,
    climbWhole: 'Climb · whole storyboard',
    climbTitle: (numbers: string) => `Climb · panel ${numbers}`,
  },
})
