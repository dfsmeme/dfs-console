import { bilingual } from '@dfs/contracts'

export const libraryUploadAgentText = bilingual({
  zh: {
    intro: (name: unknown) => `素材库里的素材「${name}」`,
    idLine: (id: unknown) => `- 素材 ID：${id}`,
    toolNote: '- 要详情：`assets/get_asset`；录音、视频要听里面说了什么：`assets/transcribe_asset`，都按素材 ID 来',
  },
  en: {
    intro: (name: unknown) => `Asset "${name}" from the asset library`,
    idLine: (id: unknown) => `- Asset ID: ${id}`,
    toolNote:
      '- For details: `assets/get_asset`; to hear what a recording or video says: `assets/transcribe_asset`, both by asset ID',
  },
})
