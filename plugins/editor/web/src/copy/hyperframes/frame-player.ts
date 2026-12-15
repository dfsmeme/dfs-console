import { bilingual } from '@dfs/contracts'

export const framePlayerCopy = bilingual({
  zh: {
    frameTimeout: '等待画面超时，已切到新版',
    bufferTimeout: '缓冲超时，请重新播放',
    loadFailed: '画面载入失败',
    compositionFailed: (value: string | number | null | undefined, value2: string | number | null | undefined) =>
      `合成 ${value} 载入失败：${value2}`,
    scriptFailed: (value: string | number | null | undefined) => `脚本 ${value} 载入失败`,
    audioBlocked: '播放失败：浏览器阻止声音，点击播放键重试',
    mediaFailed: (asset: string | null) => `${asset ?? '音视频'} 载入失败`,
  },
  en: {
    frameTimeout: 'Frame timed out. Switched to the new version',
    bufferTimeout: 'Buffering timed out. Press play to retry',
    loadFailed: 'The frame failed to load',
    compositionFailed: (value: string | number | null | undefined, value2: string | number | null | undefined) =>
      `Composition ${value} failed to load: ${value2}`,
    scriptFailed: (value: string | number | null | undefined) => `Script ${value} failed to load`,
    audioBlocked: 'Playback failed: the browser blocked audio. Click play to retry',
    mediaFailed: (asset: string | null) => `${asset ?? 'Media'} failed to load`,
  },
})
