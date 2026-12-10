import { bilingual } from '@dfs/contracts'

export const viewerMediaCopy = bilingual({
  zh: {
    notMedia: '不是视频、音频或图片，无法查看',
    compressed: '已压缩',
    pending: '未压缩',
    failed: '压缩失败',
    original: '不压缩',
    off: '未开启压缩',
    noAsset: '素材库中没有此素材',
    compressing: '素材库正在生成压缩版，完成后可查看',
    querying: '正在查询素材库…',
    libraryCompressed: '素材库已压缩',
    libraryPending: '素材库未压缩',
    noCompressed: '无压缩版',
  },
  en: {
    notMedia: "Not a video, audio or image, can't view",
    compressed: 'Compressed',
    pending: 'Not compressed',
    failed: 'Compression failed',
    original: 'Not compressed (original)',
    off: 'Compression off',
    noAsset: "This asset isn't in the asset library",
    compressing: 'The asset library is making a compressed version. View it when done',
    querying: 'Querying the asset library…',
    libraryCompressed: 'Compressed in the asset library',
    libraryPending: 'Not compressed in the asset library',
    noCompressed: 'No compressed version',
  },
})
