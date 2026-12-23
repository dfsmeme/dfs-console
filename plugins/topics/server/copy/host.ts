import { bilingual } from '@dfs/contracts'

export const hostCopy = bilingual({
  zh: {
    needConsole: '需要从工作台打开选题',
    notSaved: (message: string) => `录屏没有存进素材库${message ? `：${message}` : ''}`,
    noFolder: '找不到这个项目的目录',
    recording: '录屏',
  },
  en: {
    needConsole: 'Open Topics from the console',
    notSaved: (message: string) => `The recording was not saved to the asset library${message ? `: ${message}` : ''}`,
    noFolder: "Can't find this project's folder",
    recording: 'Screen-recording',
  },
})
