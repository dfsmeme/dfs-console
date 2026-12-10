import { bilingual } from '@dfs/contracts'

export const viewerCopy = bilingual({
  zh: {
    needConsole: '在工作台中打开剪辑后可用',
    jumpNeedConsole: '在工作台中打开剪辑后可跳转',
    video: '视频',
    audio: '音频',
    image: '图片',
    file: '文件',
    fileGone: '文件已不存在',
    readingInfo: '正在读取文件信息…',
    compressedFull: '100%（压缩版）',
    originalSize: '原尺寸',
    both: '画面和声音',
    sound: '声音',
    picture: '画面',
    unknown: '未识别',
    loops: (text: string | number | null | undefined, loops: string | number | null | undefined) =>
      `${text}，循环 ${loops} 次`,
    positionGone: '未找到打开位置：片中已无此处，代码可能已修改',
    originalBlocked: (ext: string) => `浏览器不支持原片格式（${ext || '未知'}），仅可查看压缩版`,
  },
  en: {
    needConsole: 'Available once Editor is open in the console',
    jumpNeedConsole: 'Open Editor in the console to jump',
    video: 'Video',
    audio: 'Audio',
    image: 'Image',
    file: 'File',
    fileGone: 'The file no longer exists',
    readingInfo: 'Reading file info…',
    compressedFull: '100% (compressed)',
    originalSize: 'Original size',
    both: 'Picture and sound',
    sound: 'Sound',
    picture: 'Picture',
    unknown: 'Not recognized',
    loops: (text: string | number | null | undefined, loops: string | number | null | undefined) =>
      `${text}, loops ${loops} times`,
    positionGone: "Open position not found: it's no longer in the video, the code may have changed",
    originalBlocked: (ext: string) =>
      `The browser doesn't support the original format (${ext || 'unknown'}). Only the compressed version can be viewed`,
  },
})
