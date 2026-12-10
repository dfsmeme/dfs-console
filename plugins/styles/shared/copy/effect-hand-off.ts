import { bilingual } from '@dfs/contracts'

export const effectHandOffCopy = bilingual({
  zh: {
    interrupted: '整理效果断了，还没存下；暂存的描述和代码都在，可以在效果页点「重新交给助手」接着整理',
    curate: '整理效果',
    revise: '调整效果',
  },
  en: {
    interrupted:
      'Effect curation was interrupted and isn\'t saved yet. The draft description and code are kept. Click "Hand to agent again" on the effect page to continue',
    curate: 'Curate effect',
    revise: 'Adjust effect',
  },
})
