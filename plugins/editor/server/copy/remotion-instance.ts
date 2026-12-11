import { bilingual } from '@dfs/contracts'

export const remotionInstanceCopy = bilingual({
  zh: {
    notMedia: '不是视频、音频或图片',
    grabFailed: '截图失败',
    cantOpen: (message: string | number | null | undefined) => `无法打开工程：${message}`,
    project: (remotionDir: string | number | null | undefined, entry: string | number | null | undefined) =>
      `工程：${remotionDir}（入口 ${entry}）`,
    notInstalled: (value: string | number | null | undefined) => `未安装依赖：缺 ${value}`,
    versionMismatch: (project: string | number | null | undefined, editor: string | number | null | undefined) =>
      `Remotion 版本不一致：工程 ${project}，剪辑 ${editor}`,
    cache: (cacheDir: string | number | null | undefined) => `缓存：${cacheDir}`,
    data: (dataDir: string | number | null | undefined) => `数据：${dataDir}`,
  },
  en: {
    notMedia: 'Not a video, audio or image',
    grabFailed: 'Screenshot failed',
    cantOpen: (message: string | number | null | undefined) => `Can't open the project: ${message}`,
    project: (remotionDir: string | number | null | undefined, entry: string | number | null | undefined) =>
      `Project: ${remotionDir} (entry ${entry})`,
    notInstalled: (value: string | number | null | undefined) => `Dependencies not installed: missing ${value}`,
    versionMismatch: (project: string | number | null | undefined, editor: string | number | null | undefined) =>
      `Remotion version mismatch: project ${project}, Editor ${editor}`,
    cache: (cacheDir: string | number | null | undefined) => `Cache: ${cacheDir}`,
    data: (dataDir: string | number | null | undefined) => `Data: ${dataDir}`,
  },
})
