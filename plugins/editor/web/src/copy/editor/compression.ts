import { bilingual } from '@dfs/contracts'

export const compressionCopy = bilingual({
  zh: {
    video: '视频',
    audio: '音频',
    image: '图片',
    font: '字体',
    compressed: (
      ready: string | number | null | undefined,
      total: string | number | null | undefined,
      value: string | number | null | undefined,
    ) => `已压缩 ${ready}/${total} 个${value}`,
    remoteWaiting: (waiting: string | number | null | undefined) =>
      `远程访问：当前合成还有 ${waiting} 个素材暂时无法播放`,
    running: (value: string | number | null | undefined) => `正在压缩：${value}`,
    failed: (value: string | number | null | undefined) => `压缩失败：\n${value}`,
    failedCount: (failed: string | number | null | undefined) => ` · ${failed} 个失败`,
    preparing: (waiting: string | number | null | undefined, mediaCount: string | number | null | undefined) =>
      `正在准备 ${waiting}/${mediaCount}`,
    prepare: (progress: string | number | null | undefined) => `准备 ${progress}`,
    compressFailed: (value: string | number | null | undefined, failed: string | number | null | undefined) =>
      `压缩${value} ${failed} 个失败`,
    compressPercent: (progress: string | number | null | undefined) => `压缩 ${progress}`,
    compressCount: (ready: string | number | null | undefined, total: string | number | null | undefined) =>
      `压缩 ${ready}/${total}`,
    compressShort: (short: string | number | null | undefined) => `压缩 ${short}`,
  },
  en: {
    video: 'videos',
    audio: 'audio',
    image: 'images',
    font: 'fonts',
    compressed: (
      ready: string | number | null | undefined,
      total: string | number | null | undefined,
      value: string | number | null | undefined,
    ) => `Compressed ${ready}/${total}${value}`,
    remoteWaiting: (waiting: string | number | null | undefined) =>
      `Remote access: ${waiting} assets in this composition aren't playable yet`,
    running: (value: string | number | null | undefined) => `Compressing: ${value}`,
    failed: (value: string | number | null | undefined) => `Compression failed:\n${value}`,
    failedCount: (failed: string | number | null | undefined) => ` · ${failed} failed`,
    preparing: (waiting: string | number | null | undefined, mediaCount: string | number | null | undefined) =>
      `Preparing ${waiting}/${mediaCount}`,
    prepare: (progress: string | number | null | undefined) => `Preparing ${progress}`,
    compressFailed: (value: string | number | null | undefined, failed: string | number | null | undefined) =>
      `Compress${value} ${failed} failed`,
    compressPercent: (progress: string | number | null | undefined) => `Compress ${progress}`,
    compressCount: (ready: string | number | null | undefined, total: string | number | null | undefined) =>
      `Compress ${ready}/${total}`,
    compressShort: (short: string | number | null | undefined) => `Compress ${short}`,
  },
})
