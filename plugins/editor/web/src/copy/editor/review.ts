import { bilingual } from '@dfs/contracts'
export const reviewCopy = bilingual({
  zh: { gone: '样片或镜头已变化，无法定位到原画面。意见仍在清单里。', failed: '没有记下，请重试' },
  en: {
    gone: 'The sample or shot changed. Could not locate the original frame. Your note is still in the list.',
    failed: 'Note not saved. Try again.',
  },
})
