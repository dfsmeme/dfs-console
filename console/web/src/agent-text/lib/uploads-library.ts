import { bilingual } from '@dfs/contracts'

export const libraryUploadAgentText = bilingual({
  zh: {
    intro: (name: unknown) => `素材库里的素材「${name}」`,
    idLine: (id: unknown) => `- 素材 ID：${id}`,
    toolNote: '要看详情用 get_asset，要放进工程用 add_asset，都按素材 ID 来',
  },
  en: {
    intro: (name: unknown) => `Asset "${name}" from the asset library`,
    idLine: (id: unknown) => `- Asset ID: ${id}`,
    toolNote: 'Use get_asset for details and add_asset to put it in the engine, both by asset ID',
  },
})
