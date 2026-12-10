import { bilingual } from '@dfs/contracts'

export const renderButtonCopy = bilingual({
  zh: {
    done: '出片成功',
    doneBody: (
      round: string | number | null | undefined,
      name: string | number | null | undefined,
      startedAt: string | number | null | undefined,
    ) => `第 ${round} 轮 · ${name}，用时 ${startedAt}`,
    view: '查看成片',
    failed: (name: string | number | null | undefined) => `出片失败：${name}`,
    unknown: '原因未知',
    details: '查看详情',
    render: '出片',
  },
  en: {
    done: 'Render finished',
    doneBody: (
      round: string | number | null | undefined,
      name: string | number | null | undefined,
      startedAt: string | number | null | undefined,
    ) => `Round ${round} · ${name}, took ${startedAt}`,
    view: 'View video',
    failed: (name: string | number | null | undefined) => `Render failed: ${name}`,
    unknown: 'Unknown reason',
    details: 'View details',
    render: 'Render',
  },
})
