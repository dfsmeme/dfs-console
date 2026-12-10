import { bilingual } from '@dfs/contracts'

export const rendersAgentText = bilingual({
  zh: {
    retroText: (round: unknown, out: unknown) =>
      `请复盘这个工程，照 skill『加固风格』（style-reinforce）的「复盘」：读这个工程的对话、分镜上的意见和历史、撤销的轮次、照用法查的结果（第 ${round} 轮成片 ${out}），给用到的风格一次提一批提议；回复里另写看到但没提的。`,
  },
  en: {
    retroText: (round: unknown, out: unknown) =>
      `Please run a retrospective on this engine, following "Retrospective" in the skill "Reinforce a style" (style-reinforce): read this engine's chats, the comments and history on the storyboard, the undone rounds and the results checked against the usage (round ${round} render ${out}), then give the styles in use one batch of proposals; in your reply, list separately what you noticed but didn't propose.`,
  },
})
