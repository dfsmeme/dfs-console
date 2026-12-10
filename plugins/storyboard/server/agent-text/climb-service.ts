import { bilingual } from '@dfs/contracts'

type Value = string | number | null | undefined

export const climbServiceAgentText = bilingual({
  zh: {
    inClimb: '你在爬坡里改，不直接写分镜：用 save_climb_round 把这一轮的结果存成建议',
    onlyImprover: '只有这次爬坡改的一方能存这一轮',
    notRunning: '这次爬坡没有在跑',
    noImproving: '现在没有在改的一轮',
    wrongRound: (improving: Value, improving2: Value) => `现在改的是${improving}，round 写 ${improving2}`,
    checksFailed: (failed: Value, value: Value) =>
      `检查没过 ${failed} 项${value}：没过的会写给评审，也拦住负责人采纳，改好再存一次`,
    saved: '存好了；这一轮的回复只写改了什么',
  },
  en: {
    inClimb:
      "You're improving inside a hill climb, so don't write the storyboard directly: save this round's result as a suggestion with save_climb_round",
    onlyImprover: 'Only the side that improves in this hill climb can save this round',
    notRunning: "This hill climb isn't running",
    noImproving: 'No round is being improved right now',
    wrongRound: (improving: Value, improving2: Value) =>
      `The round being improved is ${improving}; set round to ${improving2}`,
    checksFailed: (failed: Value, value: Value) =>
      `${failed} checks failed${value}: failed checks are passed to the reviewer and keep the user from adopting it; fix them and save again`,
    saved: 'Saved; in your reply for this round, only say what you changed',
  },
})
