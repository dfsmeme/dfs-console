import { bilingual } from '@dfs/contracts'

export const hyperframesEditorCopy = bilingual({
  zh: {
    versionMismatch: (note: string | number | null | undefined) => `HyperFrames 版本不一致：${note}`,
    blocked: (blockedCount: string | number | null | undefined) => `已拦截 ${blockedCount} 个外网地址`,
    blockedBody: (value: string | number | null | undefined) =>
      `预览不连接外网，以下资源未载入，需放入项目后引用：\n${value}`,
    problems: (count: number) => `项目出错 ${count}`,
    segment: '片段',
    pause: '暂停',
    play: '播放',
    buffering: '正在缓冲',
    loading: '正在载入…',
    notLoaded: '画面未载入',
    frameShape: (shape: 'portrait' | 'landscape' | 'square', size: string) =>
      `${{ portrait: '竖', landscape: '横', square: '方' }[shape]} ${size}`,
  },
  en: {
    versionMismatch: (note: string | number | null | undefined) => `HyperFrames version mismatch: ${note}`,
    blocked: (blockedCount: string | number | null | undefined) => `Blocked ${blockedCount} external addresses`,
    blockedBody: (value: string | number | null | undefined) =>
      `The preview doesn't connect to the internet. These resources weren't loaded. Put them in the project and reference them there:\n${value}`,
    problems: (count: number) => `${count} project ${count === 1 ? 'error' : 'errors'}`,
    segment: 'Segment',
    pause: 'Pause',
    play: 'Play',
    buffering: 'Buffering',
    loading: 'Loading…',
    notLoaded: 'Frame not loaded',
    frameShape: (shape: 'portrait' | 'landscape' | 'square', size: string) => `${size} ${shape}`,
  },
})
