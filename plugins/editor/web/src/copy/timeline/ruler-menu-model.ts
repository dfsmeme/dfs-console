import { bilingual } from '@dfs/contracts'

export const rulerMenuCopy = bilingual({
  zh: {
    jumpNeedConsole: '在工作台中打开剪辑后可跳转',
    climbNeedConsole: '在工作台中打开剪辑后可爬坡',
    thisSegment: '此段',
    thisShot: '此镜头',
    thisPanel: '此分镜',
    thisMotion: '此动效',
    addNote: '添加意见',
    notInBoard: (label: string | number | null | undefined, SHOT_MARKER_PREFIX: string | number | null | undefined) =>
      `分镜表和镜头表中没有 ${label}：代码中镜头的标记须写成 ${SHOT_MARKER_PREFIX} 加镜头 ID`,
    wholeOnly: (label: string | number | null | undefined) => `分镜表和镜头表中没有 ${label}，只能整片爬坡`,
    tooShort: (segment: string | number | null | undefined, MIN_LOOP_FRAMES: string | number | null | undefined) =>
      `${segment}过短（不足 ${MIN_LOOP_FRAMES} 帧），无法播放`,
    jumpStart: '跳到开头',
    stopPlay: '停止播放',
    playOnly: (segment: string | number | null | undefined) => `仅播放${segment}`,
    stopLoop: '停止循环',
    loopIt: (segment: string | number | null | undefined) => `循环${segment}`,
    viewInBoard: '在分镜中查看',
    viewInShotList: '在镜头表中查看',
    climb: '爬坡',
    loop: '循环',
    playOnlyShort: '仅播放',
  },
  en: {
    jumpNeedConsole: 'Open Editor in the console to jump',
    climbNeedConsole: 'Open Editor in the console to climb',
    thisSegment: 'this segment',
    thisShot: 'this shot',
    thisPanel: 'this panel',
    thisMotion: 'this motion',
    addNote: 'Add note',
    notInBoard: (label: string | number | null | undefined, SHOT_MARKER_PREFIX: string | number | null | undefined) =>
      `${label} isn't in the storyboard or shot list: shot markers in the code must be ${SHOT_MARKER_PREFIX} plus the shot ID`,
    wholeOnly: (label: string | number | null | undefined) =>
      `${label} isn't in the storyboard or shot list. Only the whole video can be climbed`,
    tooShort: (segment: string | number | null | undefined, MIN_LOOP_FRAMES: string | number | null | undefined) =>
      `${segment} is too short (under ${MIN_LOOP_FRAMES} frames) to play`,
    jumpStart: 'Jump to start',
    stopPlay: 'Stop playing',
    playOnly: (segment: string | number | null | undefined) => `Play only ${segment}`,
    stopLoop: 'Stop looping',
    loopIt: (segment: string | number | null | undefined) => `Loop ${segment}`,
    viewInBoard: 'View in storyboard',
    viewInShotList: 'View in shot list',
    climb: 'Climb',
    loop: 'Loop',
    playOnlyShort: 'Play only',
  },
})
