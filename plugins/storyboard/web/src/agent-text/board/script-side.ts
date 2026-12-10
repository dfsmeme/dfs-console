import { bilingual } from '@dfs/contracts'

export const scriptSideAgentText = bilingual({
  zh: {
    splitText: '请照分镜表的文案拆成粗分镜，先读 skill『拆粗分镜』（storyboard-rough）。',
    placeText:
      '文案里这几句还没落进哪条分镜的口播，请补进去：接进前后文对应的那条，或者在合适的位置加一条粗分镜（照 skill『拆粗分镜』（storyboard-rough））；补进的那条已经有镜头时，把这几句放进一个镜头。',
  },
  en: {
    splitText:
      'Please split the storyboard script into panels; first read the skill "Split into panels" (storyboard-rough).',
    placeText:
      'These script sentences aren\'t in any panel\'s voiceover yet; please add them: into the panel that matches the surrounding text, or as a new panel in a fitting place (as in the skill "Split into panels" (storyboard-rough)); if the panel they go into already has shots, put these sentences into a shot.',
  },
})
