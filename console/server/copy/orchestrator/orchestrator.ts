import { bilingual } from '@dfs/contracts'

export const orchestratorCopy = bilingual({
  zh: {
    handOffDepth: (
      maxSubtaskDepth: string | number | null | undefined,
      maxSubtaskDepth2: string | number | null | undefined,
    ) => `子会话最多 ${maxSubtaskDepth} 层，这个会话已在第 ${maxSubtaskDepth2} 层，无法新开子会话：整页打开再试`,
    problemPart: (problem: string | number | null | undefined) => `：${problem}`,
    unusable: ' 不可用',
    noAgent: (value: string | number | null | undefined) => `没有配好能用的助手${value}：先在设置里装好、登录一个`,
    handOffEmpty: '交接卡片要有标题和内容',
    noProject: (given: string | number | null | undefined) => `没有项目 ${given}`,
    needProject: '要先有一个项目：会话开在项目里',
    reasons: (value: string | number | null | undefined) => `（${value}）`,
    reasonSeparator: '；',
  },
  en: {
    handOffDepth: (
      maxSubtaskDepth: string | number | null | undefined,
      maxSubtaskDepth2: string | number | null | undefined,
    ) =>
      `Child chats go at most ${maxSubtaskDepth} levels deep, and this chat is already at level ${maxSubtaskDepth2}, so it can't open one. Open it as a full page and hand off there`,
    problemPart: (problem: string | number | null | undefined) => `: ${problem}`,
    unusable: 'is unavailable',
    noAgent: (value: string | number | null | undefined) =>
      `No usable agent is set up${value}. Install and sign in to one in Settings first`,
    handOffEmpty: 'A handoff card needs a title and content',
    noProject: (given: string | number | null | undefined) => `Project ${given} not found`,
    needProject: 'Add a project first. Chats open in a project',
    reasons: (value: string | number | null | undefined) => `(${value})`,
    reasonSeparator: '; ',
  },
})
