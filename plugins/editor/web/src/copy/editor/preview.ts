import { bilingual } from '@dfs/contracts'

export const previewCopy = bilingual({
  zh: {
    autoReload: '保存代码后自动重新载入',
    segment: '片段',
    picked: '选中',
    loading: '正在载入…',
    frameError: (frame: string | number | null | undefined) => `第 ${frame} 帧出错`,
    retry: '重试',
    frameErrorPick: '此帧出错，无法选择',
    cantPick: '此处无法选择',
    frameErrorShort: '此帧出错',
    play: '播放',
    pause: '暂停',
  },
  en: {
    autoReload: 'Reloads automatically after saving the code',
    segment: 'Segment',
    picked: 'Selected',
    loading: 'Loading…',
    frameError: (frame: string | number | null | undefined) => `Error at frame ${frame}`,
    retry: 'Retry',
    frameErrorPick: "This frame has an error and can't be selected",
    cantPick: "Can't select here",
    frameErrorShort: 'Frame error',
    play: 'Play',
    pause: 'Pause',
  },
})
