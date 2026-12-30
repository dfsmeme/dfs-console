import { bilingual } from '@dfs/contracts'

export const assetCardsAgentText = bilingual({
  zh: {
    separator: '、',
    notPulled: (paths: string) => `- 清单里的这些还没拉到工程里：${paths}`,
    placementUnknown: '- 工作台没能核实这个素材在工程里的文件是否到位，别当成已经在；用之前先查',
    rechecked: '[下面这些素材卡片是工作台按现在的素材库重新核实的，以这里为准]',
    unverified: (title: string, id: string, error: string) =>
      `「${title}」（${id}）未核实，不能按历史说明使用：${error}`,
    stale: (title: string, error: string) => `「${title}」：${error}`,
    gone: (title: string, id: string) =>
      `「${title}」（${id}）素材库里已经没有了，不能用；照这句告诉负责人，不要找本机路径`,
  },
  en: {
    separator: ', ',
    notPulled: (paths: string) => `- Listed in the manifest but not pulled into the project yet: ${paths}`,
    placementUnknown:
      "- The console could not verify whether this asset's files are in place in the project. Do not assume they are; check before using them",
    rechecked: '[The console re-checked these asset cards against the asset library just now; go by this]',
    unverified: (title: string, id: string, error: string) =>
      `"${title}" (${id}) is unverified. Do not rely on the historical description: ${error}`,
    stale: (title: string, error: string) => `"${title}": ${error}`,
    gone: (title: string, id: string) =>
      `"${title}" (${id}) is no longer in the asset library and cannot be used. Tell the owner exactly this; do not look for a local path`,
  },
})
