import { bilingual } from '@dfs/contracts'

export const projectDeleteCopy = bilingual({
  zh: {
    wrongProject: '此剪辑进程打开的不是该项目',
    textError: (text: string | number | null | undefined, error: string | number | null | undefined) =>
      `${text}（${error}）`,
    rendering: (rendering: string | number | null | undefined) => `剪辑正在出片（${rendering}），请先停止`,
    cacheFailed: '剪辑的缓存删除失败',
    recordsFailed: '剪辑的出片记录删除失败',
  },
  en: {
    wrongProject: "This Editor process isn't serving this project",
    textError: (text: string | number | null | undefined, error: string | number | null | undefined) =>
      `${text} (${error})`,
    rendering: (rendering: string | number | null | undefined) => `Editor is rendering (${rendering}). Stop it first`,
    cacheFailed: "Couldn't delete Editor's cache",
    recordsFailed: "Couldn't delete Editor's render records",
  },
})
