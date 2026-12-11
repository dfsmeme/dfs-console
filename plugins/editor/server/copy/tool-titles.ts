import { bilingual } from '@dfs/contracts'

export const toolTitlesCopy = bilingual({
  zh: {
    addAssetsToProject: '把素材加进项目',
    grabFrames: '截帧',
    metricCheck: '量化检查',
    render: '出片',
    renderStatus: '出片的进度和结果',
    stopRender: '停止出片',
    andMore: (shown: string, total: number) => `${shown} 等 ${total} 个`,
  },
  en: {
    addAssetsToProject: 'Add assets to project',
    grabFrames: 'Grab frames',
    metricCheck: 'Measured checks',
    render: 'Render',
    renderStatus: 'Render progress and results',
    stopRender: 'Stop render',
    andMore: (shown: string, total: number) => `${shown} and ${total - 2} more`,
  },
})
