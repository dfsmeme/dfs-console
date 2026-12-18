import { bilingual } from '@dfs/contracts'

export const handOffAgentText = bilingual({
  zh: {
    notInProject: '还没加到这个项目',
    readSpeech: '- 要听里面说了什么：`assets/transcribe_asset`（还在转时用同样的参数再调）',
    readLook: '- 要看画面：`assets/look_at_asset`',
    readFile: '- 要原件自己分析（节拍、响度等）：`assets/get_asset_file`（只读的一份，不进工程）',
    readDetail: '- 要详情：`assets/get_asset`',
    readUse: '- 定了要用进剪辑工程：`editor/add_asset`',
    readById: '都按素材 ID 来；读不到时照工具结果告诉负责人，不要负责人的本机路径，也不要让负责人重新上传',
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
    readSpeech:
      '- To hear what is said: `assets/transcribe_asset` (while it is still running, call again with the same arguments)',
    readLook: '- To see the picture: `assets/look_at_asset`',
    readFile:
      '- To analyse the original yourself (beats, loudness and so on): `assets/get_asset_file` (a read-only copy that stays out of the project)',
    readDetail: '- For details: `assets/get_asset`',
    readUse: '- Once decided to use it in the editing project: `editor/add_asset`',
    readById:
      'Always go by asset ID; if it cannot be read, tell the owner what the tool said, and never ask for a local path or a re-upload',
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
