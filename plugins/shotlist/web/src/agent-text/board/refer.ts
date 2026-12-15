import { bilingual } from '@dfs/contracts'

export const referAgentText = bilingual({
  zh: {
    shots: (ids: string) => `镜头表里的镜头，ID：${ids}。用 get_shots 分批读取。`,
    motions: (ids: string) =>
      `镜头表里的动效，括号里是它从哪个镜头到哪个镜头：${ids}。用 get_shots 读这些镜头时一起看。`,
  },
  en: {
    shots: (ids: string) => `Shots from the shot list, IDs: ${ids}. Read them in batches using get_shots.`,
    motions: (ids: string) =>
      `Motions from the shot list, with the first and last shot in parentheses: ${ids}. Read them along with those shots using get_shots.`,
  },
})
