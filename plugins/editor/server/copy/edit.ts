import { bilingual } from '@dfs/contracts'

export const editCopy = bilingual({
  zh: {
    conflict: '图层刚被改过，请重新读取后再改',
    noDuration: 'index.html 里的片长写法改不了，请写成 duration=秒数',
    onlyWeb: '只有网页工程能用图层',
    badRequest: '请求格式不对',
    noBoard: '要在工作台里打开项目才能读分镜表',
    emptyBoard: '分镜表还是空的，先做分镜',
    hasLayers: '已经有图层了，铺初剪会盖掉它们。先删掉再铺，或直接改现有图层',
    outside: '文件不在视频工程目录里',
    gone: '文件找不到',
    notMedia: '不是能放的视频、声音或图片',
    segmentGone: '选的片段超出了文件长度',
    panel: (index: number, name: string) => `第 ${index} 条${name ? `“${name}”` : ''}`,
    voiceMissing: (panel: string, line: string, reason: string) => `${panel}：“${line}”的录音没铺上（${reason}）`,
    noTake: (panel: string, line: string, seconds: number) => `${panel}：“${line}”还没有录音，按语速估了 ${seconds} 秒`,
    noPicture: (panel: string, what: string) => `${panel}：“${what}”还没有画面`,
    pictureFailed: (panel: string, what: string, reason: string) =>
      `${panel}：${what ? `“${what}”` : '有个素材'}没铺上（${reason}）`,
    soundSkipped: (panel: string, what: string) => `${panel}：“${what}”是声音，没有自动铺`,
    noMaterials: (panel: string) => `${panel}：没有配图素材`,
    tooShort: (panel: string, seconds: number) => `${panel}：画面比口播短 ${seconds} 秒`,
  },
  en: {
    conflict: 'The layers just changed. Read them again before editing',
    noDuration: "Couldn't change the duration in index.html. Write it as duration=seconds",
    onlyWeb: 'Layers only work in web projects',
    badRequest: 'Malformed request',
    noBoard: 'Open the project in the console to read its storyboard',
    emptyBoard: 'The storyboard is empty. Make the storyboard first',
    hasLayers: 'There are layers already and a rough cut would replace them. Delete them first or edit them directly',
    outside: 'the file is outside the video project folder',
    gone: 'file not found',
    notMedia: 'not a playable video, sound or image',
    segmentGone: 'the chosen segment is past the end of the file',
    panel: (index: number, name: string) => `Panel ${index}${name ? ` "${name}"` : ''}`,
    voiceMissing: (panel: string, line: string, reason: string) =>
      `${panel}: the recording for "${line}" wasn't placed (${reason})`,
    noTake: (panel: string, line: string, seconds: number) =>
      `${panel}: "${line}" has no recording yet, estimated at ${seconds} s`,
    noPicture: (panel: string, what: string) => `${panel}: "${what}" has no picture yet`,
    pictureFailed: (panel: string, what: string, reason: string) =>
      `${panel}: ${what ? `"${what}"` : 'an asset'} wasn't placed (${reason})`,
    soundSkipped: (panel: string, what: string) => `${panel}: "${what}" is sound and wasn't placed automatically`,
    noMaterials: (panel: string) => `${panel}: no visual assets`,
    tooShort: (panel: string, seconds: number) => `${panel}: the pictures are ${seconds} s shorter than the voiceover`,
  },
})
