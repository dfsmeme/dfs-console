import { ASSET_KIND_LABELS, bilingual } from '@dfs/contracts'

export const assetCardCopy = bilingual({
  zh: {
    shortScreen: ASSET_KIND_LABELS.zh.screen,
    thumbnailing: '正在生成缩略图…',
    previewing: '正在压缩',
    previewFailed: '压缩版生成失败',
    renameFailed: '重命名失败',
    name: '名字',
  },
  en: {
    shortScreen: 'Screen',
    thumbnailing: 'Making thumbnail…',
    previewing: 'Compressing',
    previewFailed: 'Compression failed',
    renameFailed: "Couldn't rename",
    name: 'Name',
  },
})
