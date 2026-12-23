import { bilingual } from '@dfs/contracts'

export const toolTitlesCopy = bilingual({
  zh: {
    transcribe: '转写录音',
    cutVoiceover: '口播精剪',
    assetFile: '取原件',
    findAssets: '找素材',
    viewAssetInfo: '看素材的信息',
    viewAssetFrames: '看素材的画面',
    saveToLibrary: '加入素材库',
    andMore: (shown: string, total: number) => `${shown} 等 ${total} 个`,
  },
  en: {
    transcribe: 'Transcribe audio',
    cutVoiceover: 'Cut voiceover',
    assetFile: 'Get original',
    findAssets: 'Find assets',
    viewAssetInfo: 'View asset info',
    viewAssetFrames: 'View asset frames',
    saveToLibrary: 'Add to asset library',
    andMore: (shown: string, total: number) => `${shown} and ${total - 2} more`,
  },
})
