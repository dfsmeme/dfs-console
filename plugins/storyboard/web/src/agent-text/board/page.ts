import { bilingual } from '@dfs/contracts'

export const pageAgentText = bilingual({
  zh: {
    writeText: '请按负责人下面说的写粗分镜，先读 skill『拆粗分镜』（storyboard-rough）。',
    retroText:
      '请复盘这个工程，照 skill『加固风格』（style-reinforce）的「复盘」：读这个工程的对话、分镜上的意见和历史、撤销的轮次、照用法查的结果，给用到的风格一次提一批提议；回复里另写看到但没提的。',
  },
  en: {
    writeText:
      'Please write panels as the user says below; first read the skill "Split into panels" (storyboard-rough).',
    retroText:
      'Please run a retrospective on this engine, following "Retrospective" in the skill "Reinforce a style" (style-reinforce): read this engine\'s chats, the comments and history on the storyboard, the undone rounds and the results checked against the usage, then give the styles in use one batch of proposals; in your reply, list separately what you noticed but didn\'t propose.',
  },
})
