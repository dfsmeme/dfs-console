import { bilingual } from '@dfs/contracts'

export const previewFullscreenCopy = bilingual({
  zh: {
    prevFrame: '上一帧（←）',
    nextFrame: '下一帧（→）',
    play: '播放',
    pause: '暂停',
    playPause: (playing: boolean) => `${playing ? '暂停' : '播放'}（空格）`,
    speed: (rate: string | number | null | undefined) => `速度 ${rate}×`,
    speedHint: '播放速度（< 减速，> 加速）',
    mute: '静音',
    unmute: '取消静音',
    viewSource: '查看原片',
    viewingSource: '正在查看原片',
  },
  en: {
    prevFrame: 'Previous frame (←)',
    nextFrame: 'Next frame (→)',
    play: 'Play',
    pause: 'Pause',
    playPause: (playing: boolean) => `${playing ? 'Pause' : 'Play'} (Space)`,
    speed: (rate: string | number | null | undefined) => `Speed ${rate}×`,
    speedHint: 'Playback speed (< slower, > faster)',
    mute: 'Mute',
    unmute: 'Unmute',
    viewSource: 'View source',
    viewingSource: 'Viewing source',
  },
})
