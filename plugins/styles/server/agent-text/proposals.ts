import { bilingual } from '@dfs/contracts'

export const proposalsAgentText = bilingual({
  zh: {
    declinedBefore: (id: unknown) => `负责人拒过这一条（${id}）：不再提`,
    alreadyPending: (id: unknown) => `已经在待采纳里（${id}）：等负责人处理`,
    findMissing: '这一节里没有 find 写的那段字：用 get_usage 取这一节现在的字',
    alreadyThere: '用法这一节里已经有了',
  },
  en: {
    declinedBefore: (id: unknown) => `The user declined this before (${id}): don't propose it again`,
    alreadyPending: (id: unknown) => `Already waiting to be adopted (${id}): leave it to the user`,
    findMissing: "This section doesn't contain the text in find: get the section's current text with get_usage",
    alreadyThere: 'This usage section already has it',
  },
})
