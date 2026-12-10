import { bilingual } from '@dfs/contracts'

export const tabMenuCopy = bilingual({
  zh: {
    close: '关闭',
    closeOthers: '关闭其他标签',
    closeRight: '关闭右侧标签',
    copyLink: '复制窗口链接',
    openPage: '在浏览器新标签页打开',
    lastNewTab: '仅剩一个新标签页，无法关闭',
    noOthers: '没有其他标签',
    noneRight: '右侧没有标签',
    noWindow: '新标签页中尚未打开窗口',
    notReady: '尚未读取到此窗口的插件',
    panelOnly: (name: string | number | null | undefined) => `${name}不能整页打开，只能在工作面板中使用`,
  },
  en: {
    close: 'Close',
    closeOthers: 'Close other tabs',
    closeRight: 'Close tabs to the right',
    copyLink: 'Copy window link',
    openPage: 'Open in new browser tab',
    lastNewTab: "The only new tab can't be closed",
    noOthers: 'No other tabs',
    noneRight: 'No tabs to the right',
    noWindow: 'No window opened in the new tab yet',
    notReady: "This window's plugin hasn't loaded yet",
    panelOnly: (name: string | number | null | undefined) =>
      `${name} can't open as a full page. Use it in the work panel`,
  },
})
