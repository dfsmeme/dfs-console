import { bilingual } from '@dfs/contracts'

export const questionsCopy = bilingual({
  zh: {
    mismatch: '回答与问题不匹配，请刷新后重新回答',
    unanswered: (header: string | number | null | undefined) => `"${header}"尚未回答`,
    singleChoice: (header: string | number | null | undefined) => `"${header}"只能选一个`,
  },
  en: {
    mismatch: "The answers don't match the questions. Refresh and answer again",
    unanswered: (header: string | number | null | undefined) => `"${header}" isn't answered`,
    singleChoice: (header: string | number | null | undefined) => `"${header}" takes only one choice`,
  },
})
