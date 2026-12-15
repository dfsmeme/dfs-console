import { bilingual } from '@dfs/contracts'

export const previewMenuCopy = bilingual({
  zh: {
    cantNote: '此处无法添加意见',
    needPoint: '需在画面上右键或长按以确定位置',
    pickHere: '选中此处',
    addNote: '添加意见',
    pause: '暂停',
    play: '播放',
    copyTime: '复制当前时间',
    timeFrame: (fps: string | number | null | undefined, value: string | number | null | undefined) =>
      `${fps}（第 ${value} 帧）`,
  },
  en: {
    cantNote: "Can't add a note here",
    needPoint: 'Right-click or long-press on the frame to set a position',
    pickHere: 'Select here',
    addNote: 'Add note',
    pause: 'Pause',
    play: 'Play',
    copyTime: 'Copy current time',
    timeFrame: (fps: string | number | null | undefined, value: string | number | null | undefined) =>
      `${fps} (frame ${value})`,
  },
})
