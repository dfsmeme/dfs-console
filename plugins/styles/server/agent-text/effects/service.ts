import { bilingual } from '@dfs/contracts'

export const effectsServiceAgentText = bilingual({
  zh: {
    nondeterministic:
      '同一帧渲了两次不一样：效果里有不照时间线画的东西（Date.now、performance.now、requestAnimationFrame、setTimeout、没用 random 的随机、视频自己播）；照 skill『整理效果』的「每一帧照时间线画」改',
  },
  en: {
    nondeterministic:
      'The same frame rendered differently twice: something in the effect isn\'t drawn from the timeline (Date.now, performance.now, requestAnimationFrame, setTimeout, randomness not from random, a video playing by itself); fix it as in "Draw every frame from the timeline" in the skill "Curate an effect"',
  },
})
