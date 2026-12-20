import { bilingual } from '@dfs/contracts'

export const transportCopy = bilingual({
  zh: {
    labelShortcut: (label: string | number | null | undefined, shortcut: string | number | null | undefined) =>
      `${label}（${shortcut}）`,
    toStart: '跳到开头',
    back: '后退一秒',
    prevFrame: '上一帧',
    pause: '暂停',
    play: '播放',
    nextFrame: '下一帧',
    forward: '前进一秒',
    toEnd: '跳到结尾',
    frame: '帧',
    speed: '速度',
    speedHint: '播放速度（< 减速，> 加速）',
    unmute: '取消静音',
    mute: '静音',
    playPause: (playing: boolean) => `${playing ? '暂停' : '播放'}（空格）`,
  },
  en: {
    labelShortcut: (label: string | number | null | undefined, shortcut: string | number | null | undefined) =>
      `${label} (${shortcut})`,
    toStart: 'Jump to start',
    back: 'Back one second',
    prevFrame: 'Previous frame',
    pause: 'Pause',
    play: 'Play',
    nextFrame: 'Next frame',
    forward: 'Forward one second',
    toEnd: 'Jump to end',
    frame: 'Frame',
    speed: 'Speed',
    speedHint: 'Playback speed (< slower, > faster)',
    unmute: 'Unmute',
    mute: 'Mute',
    playPause: (playing: boolean) => `${playing ? 'Pause' : 'Play'} (Space)`,
  },
})
