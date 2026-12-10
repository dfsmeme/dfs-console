import { bilingual } from '@dfs/contracts'

export const proposalCardCopy = bilingual({
  zh: {
    title: '风格提议 ·',
    waiting: (waiting: string | number | null | undefined) => `${waiting} 条待采纳`,
    allDone: '都处理了',
    retry: '重试',
    loading: '正在读取…',
    notFound: '没有这批提议',
  },
  en: {
    title: 'Style proposals · ',
    waiting: (waiting: string | number | null | undefined) => `${waiting} waiting`,
    allDone: 'All handled',
    retry: 'Retry',
    loading: 'Loading…',
    notFound: 'Proposals not found',
  },
})
