import { bilingual } from '@dfs/contracts'

export const effectSitesCopy = bilingual({
  zh: {
    needConsole: '在工作台中打开剪辑后才能看效果的演示',
    badAddress: '效果的地址不对：要写成 eff_ 加 26 位，草稿再加 @draft',
    curating: '整理中',
    version: (version: string | number | null | undefined) => `第 ${version} 版`,
    stylesBad: (status: string | number | null | undefined) => `风格插件响应异常（状态 ${status}）`,
    siteName: (name: string, which: string) => `效果「${name || '未命名'}」${which ? ` · ${which}` : ''}`,
  },
  en: {
    needConsole: 'Open Editor in the console to view effect demos',
    badAddress: 'Invalid effect address: use eff_ plus 26 characters, plus @draft for a draft',
    curating: 'Curating',
    version: (version: string | number | null | undefined) => `Version ${version}`,
    stylesBad: (status: string | number | null | undefined) =>
      `The Styles plugin responded unexpectedly (status ${status})`,
    siteName: (name: string, which: string) => `Effect "${name || 'Untitled'}"${which ? ` · ${which}` : ''}`,
  },
})
