import { bilingual } from '@dfs/contracts'

export const soloPreviewCopy = bilingual({
  zh: {
    cantPlay: '无法播放：文件不存在或格式不受支持',
    position: '播放位置',
    prevFrame: '上一帧',
    pause: '暂停',
    play: '播放',
    nextFrame: '下一帧',
    toUsedStart: '跳到使用区间的开头',
    unknownRange: '未识别片子使用的区间',
    stopLoop: '停止循环',
    loopUsed: '循环使用区间',
    rangesText: (rangesLabel: string | number | null | undefined, fps: string | number | null | undefined) =>
      `${rangesLabel}：${fps}`,
    rangesUnknown: (rangesLabel: string | number | null | undefined) => `${rangesLabel}：未识别`,
    solo: '单独预览',
    soloPrefix: '单独预览 ·',
    closeSolo: '关闭单独预览',
    noFile: '没有可播放的文件',
  },
  en: {
    cantPlay: "Can't play: the file doesn't exist or the format isn't supported",
    position: 'Position',
    prevFrame: 'Previous frame',
    pause: 'Pause',
    play: 'Play',
    nextFrame: 'Next frame',
    toUsedStart: 'Jump to the start of the used range',
    unknownRange: "The range used in the video wasn't recognized",
    stopLoop: 'Stop looping',
    loopUsed: 'Loop the used range',
    rangesText: (rangesLabel: string | number | null | undefined, fps: string | number | null | undefined) =>
      `${rangesLabel}: ${fps}`,
    rangesUnknown: (rangesLabel: string | number | null | undefined) => `${rangesLabel}: not recognized`,
    solo: 'Solo preview',
    soloPrefix: 'Solo preview ·',
    closeSolo: 'Close solo preview',
    noFile: 'No playable file',
  },
})
