import { bilingual } from '@dfs/contracts'
export const reviewCopy = bilingual({
  zh: { gone: '样片或镜头已更改，无法定位原画面。意见仍保留在清单中', failed: '意见保存失败，请重试' },
  en: {
    gone: 'The sample or shot changed. The original frame could not be located. The note remains in the list',
    failed: 'Couldn’t save the note. Try again',
  },
})
