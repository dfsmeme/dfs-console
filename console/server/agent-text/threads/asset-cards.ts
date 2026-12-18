import { bilingual } from '@dfs/contracts'

export const assetCardsAgentText = bilingual({
  zh: {
    separator: '、',
    notPulled: (paths: string) => `- 清单里的这些还没拉到工程里：${paths}`,
    rechecked: '[下面这些素材卡片是工作台按现在的素材库重新核实的，以这里为准]',
    stale: (title: string, error: string) => `「${title}」：${error}`,
    gone: (title: string, id: string) =>
      `「${title}」（${id}）素材库里已经没有了，不能用；照这句告诉负责人，不要找本机路径`,
  },
  en: {
    separator: ', ',
    notPulled: (paths: string) => `- Listed in the manifest but not pulled into the project yet: ${paths}`,
    rechecked: '[The console re-checked these asset cards against the asset library just now; go by this]',
    stale: (title: string, error: string) => `"${title}": ${error}`,
    gone: (title: string, id: string) =>
      `"${title}" (${id}) is no longer in the asset library and cannot be used. Tell the owner exactly this; do not look for a local path`,
  },
})
