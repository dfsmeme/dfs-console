import { bilingual } from '@dfs/contracts'

export const assetCardCopy = bilingual({
  zh: {
    thumbnailing: '正在生成缩略图…',
    previewing: '正在生成压缩版…',
    previewFailed: '压缩版生成失败',
    renameFailed: '重命名失败',
    name: '名字',
  },
  en: {
    thumbnailing: 'Making thumbnail…',
    previewing: 'Generating compressed version…',
    previewFailed: "Couldn't make the compressed version",
    renameFailed: "Couldn't rename",
    name: 'Name',
  },
})
