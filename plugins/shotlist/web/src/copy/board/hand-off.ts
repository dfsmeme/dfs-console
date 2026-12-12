import { bilingual } from '@dfs/contracts'

export const handOffCopy = bilingual({
  zh: {
    shots: (list: string | number | null | undefined) => `第 ${list} 个镜头`,
    motions: (list: string | number | null | undefined) => `动效 ${list}`,
    and: '和',
    commentsGone: '意见中的镜头或动效已删除，请先删除这条意见',
    commentsTooLong: '暂存的意见过长，请分批填入',
    commentsTitle: (first: string, count: number) => `镜头表意见 · ${first} · ${count} 条`,
  },
  en: {
    shots: (list: string | number | null | undefined) => `Shot ${list}`,
    motions: (list: string | number | null | undefined) => `Motion ${list}`,
    and: ' and ',
    commentsGone: 'A shot or motion in the notes was deleted. Delete that note first',
    commentsTooLong: 'The saved notes are too long. Send them in batches',
    commentsTitle: (first: string, count: number) => `Shot list notes · ${first} · ${count}`,
  },
})
