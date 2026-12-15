import { bilingual } from '@dfs/contracts'
export const reviewInstructions = bilingual({
  zh: {
    order: '请按分镜、镜头和动效、样片的顺序修改。以下位置和内容以记下时为准，先核对 ID 和当前版本，目标失效时请确认。',
  },
  en: {
    order:
      'Revise panels first, then shots and motions, then the sample. These locations and details were recorded when the notes were saved. Verify IDs and the current version. Ask if a target is gone.',
  },
})
