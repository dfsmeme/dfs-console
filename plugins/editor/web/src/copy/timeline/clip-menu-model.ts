import { bilingual } from '@dfs/contracts'

export const clipMenuCopy = bilingual({
  zh: {
    unknownFile: '未识别所用文件',
    viewInPanel: '在工作面板中查看',
    playFrom: '从此段开头播放',
    stopLoop: '停止循环',
    loop: '循环此段',
    tooShort: (MIN_LOOP_FRAMES: string | number | null | undefined) =>
      `此段过短（不足 ${MIN_LOOP_FRAMES} 帧），无法循环`,
    hand: '交给助手',
    openInAssets: '在素材库中打开',
    copyPath: '复制路径',
    openOriginal: '在浏览器中打开原文件',
  },
  en: {
    unknownFile: "The file used wasn't recognized",
    viewInPanel: 'View in the work panel',
    playFrom: 'Play from the start of this clip',
    stopLoop: 'Stop looping',
    loop: 'Loop this clip',
    tooShort: (MIN_LOOP_FRAMES: string | number | null | undefined) =>
      `This clip is too short (under ${MIN_LOOP_FRAMES} frames) to loop`,
    hand: 'Hand to agent',
    openInAssets: 'Open in Assets',
    copyPath: 'Copy path',
    openOriginal: 'Open the original file in the browser',
  },
})
