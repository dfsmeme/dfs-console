import { bilingual } from '@dfs/contracts'

export const scriptSideAgentText = bilingual({
  zh: {
    splitText: '请照分镜表的文案拆成分镜，先读 skill『拆分镜』（storyboard-rough）。',
    placeText:
      '文案里这几句还没落进哪个分镜的口播，请补进去：接进前后文对应的分镜，或者在合适的位置加一个分镜（照 skill『拆分镜』（storyboard-rough））。镜头表里的镜头由镜头表那边对上。',
  },
  en: {
    splitText:
      'Please split the storyboard script into panels; first read the skill "Split into panels" (storyboard-rough).',
    placeText:
      'These script sentences aren\'t in any panel\'s voiceover yet; please add them: into the panel that matches the surrounding text, or as a new panel in a fitting place (as in the skill "Split into panels" (storyboard-rough)). The shot list matches its shots on its own side.',
  },
})
