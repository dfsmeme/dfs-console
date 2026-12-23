import { bilingual } from '@dfs/contracts'

export const publishingAgentText = bilingual({
  zh: {
    coversTitle: (round: unknown) => `做封面 · 第 ${round} 轮`,
    covers: (round: unknown, ratios: unknown) =>
      `请给第 ${round} 轮成片做封面，要 ${ratios}。照『封面和发布准备』做：先看成片画面和商单要求，用原生 image_gen 出 3:4 主图，再以它为底图做其他比例。`,
    reviseTitle: (ratio: unknown) => `改封面 · ${ratio}`,
    revise: (round: unknown, ratio: unknown, id: unknown) =>
      `请改第 ${round} 轮成片的 ${ratio} 封面 ${id}，另存一版。要改的地方：`,
    ideasTitle: (round: unknown) => `准备发布 · 第 ${round} 轮`,
    ideas: (round: unknown) =>
      `请给第 ${round} 轮成片准备至少 10 组发布备选，每组有标题、配套文案和话题标签。照『封面和发布准备』做，只准备，不发布。`,
    activitiesTitle: (round: unknown) => `查平台活动 · 第 ${round} 轮`,
    activities: (round: unknown) =>
      `请查各平台现在适合第 ${round} 轮成片参加的创作者活动和话题标签。照『封面和发布准备』做：逐条打开官方来源页核对时间，只整理，不报名。`,
  },
  en: {
    coversTitle: (round: unknown) => `Make covers · Round ${round}`,
    covers: (round: unknown, ratios: unknown) =>
      `Make covers for the round ${round} render in ${ratios}. Follow "Covers and publishing prep": check the video frames and the commercial brief, create the 3:4 master with native image_gen, then use it as the reference for the other ratios.`,
    reviseTitle: (ratio: unknown) => `Revise cover · ${ratio}`,
    revise: (round: unknown, ratio: unknown, id: unknown) =>
      `Revise the ${ratio} cover ${id} of the round ${round} render and save it as a new version. Changes: `,
    ideasTitle: (round: unknown) => `Prepare publishing · Round ${round}`,
    ideas: (round: unknown) =>
      `Prepare at least 10 publishing options for the round ${round} render, each with a title, caption and hashtags. Follow "Covers and publishing prep". Prepare only, do not post.`,
    activitiesTitle: (round: unknown) => `Find platform activities · Round ${round}`,
    activities: (round: unknown) =>
      `Find creator programs and hashtags on each platform that suit the round ${round} render now. Follow "Covers and publishing prep": open each official source page and check its dates. Collect only, do not enter.`,
  },
})
