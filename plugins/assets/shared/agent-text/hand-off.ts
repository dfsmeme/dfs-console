import { bilingual } from '@dfs/contracts'

export const handOffAgentText = bilingual({
  zh: {
    notInProject: '还没加到这个项目',
    toolNote: '要看详情用 get_asset，要放进工程用 add_asset，都按素材 ID 来',
    intro: (name: unknown) => `素材库里的素材「${name}」`,
    idLine: (id: unknown) => `- 素材 ID：${id}`,
    kindLine: (kind: unknown) => `- 种类：${kind}`,
    durationLine: (duration: unknown) => `- 时长：${duration}`,
    resolutionLine: (resolution: unknown) => `- 分辨率：${resolution}`,
    sizeLine: (assetCount: unknown) => `- 大小：${assetCount}`,
    originProject: (origin: unknown) => `- 在哪个项目传的：${origin}`,
    originOther: (origin: unknown) => `- 怎么进的素材库：${origin}`,
    pathsLine: (value: unknown) => `- 这个项目的素材清单里放在：${value}`,
  },
  en: {
    notInProject: 'not added to this project yet',
    toolNote: 'Use get_asset for details and add_asset to put it in the engine, both by asset ID',
    intro: (name: unknown) => `Asset "${name}" from the asset library`,
    idLine: (id: unknown) => `- Asset ID: ${id}`,
    kindLine: (kind: unknown) => `- Kind: ${kind}`,
    durationLine: (duration: unknown) => `- Duration: ${duration}`,
    resolutionLine: (resolution: unknown) => `- Resolution: ${resolution}`,
    sizeLine: (assetCount: unknown) => `- Size: ${assetCount}`,
    originProject: (origin: unknown) => `- Uploaded in project: ${origin}`,
    originOther: (origin: unknown) => `- How it entered the asset library: ${origin}`,
    pathsLine: (value: unknown) => `- Placed in this project's asset manifest at: ${value}`,
  },
})
