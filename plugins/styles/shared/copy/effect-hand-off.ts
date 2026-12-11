import { bilingual } from '@dfs/contracts'

export const effectHandOffCopy = bilingual({
  zh: {
    interrupted: '整理效果已中断，尚未保存；暂存的描述和代码已保留，可在效果页点「重新交给助手」继续',
    curate: '整理效果',
    revise: '调整效果',
  },
  en: {
    interrupted:
      'Effect curation was interrupted and isn\'t saved yet. The draft description and code are kept. Click "Ask agent to curate again" on the effect page to continue',
    curate: 'Curate effect',
    revise: 'Adjust effect',
  },
})
