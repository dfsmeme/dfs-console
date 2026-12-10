import { bilingual } from '@dfs/contracts'

export const climbAgentText = bilingual({
  zh: {
    k4: (numbers: unknown, v1: unknown, skill: unknown) => `请给第 ${numbers} 条粗分镜（${v1}）爬坡，${skill}`,
    k3: '先读 skill『分镜爬坡』（storyboard-climb）。',
    k2: (skill: unknown) => `请给整份分镜爬坡，${skill}`,
    k1: '、',
    k0: '、',
  },
  en: {
    k4: (numbers: unknown, v1: unknown, skill: unknown) =>
      `Please run a hill climb on panels ${numbers} (${v1}); ${skill}`,
    k3: 'first read the skill "Storyboard hill climb" (storyboard-climb).',
    k2: (skill: unknown) => `Please run a hill climb on the whole storyboard; ${skill}`,
    k1: ', ',
    k0: ', ',
  },
})
