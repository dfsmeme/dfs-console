import { bilingual } from '@dfs/contracts'

const counted = (parts: [count: number, text: string][], separator: string) =>
  parts.flatMap(([count, text]) => (count ? [text] : [])).join(separator)

export const projectDeleteCopy = bilingual({
  zh: {
    wrongProject: '此剪辑进程打开的不是该项目',
    textError: (text: string | number | null | undefined, error: string | number | null | undefined) =>
      `${text}（${error}）`,
    rendering: (rendering: string | number | null | undefined) => `剪辑正在出片（${rendering}），请先停止`,
    detached: (rendering: string) => `剪辑正在出片（${rendering}），请等出片结束后再试`,
    cacheFailed: '剪辑的缓存删除失败',
    recordsFailed: '剪辑的出片记录删除失败',
    publishing: (covers: number, ideas: number, activities: number) =>
      counted(
        [
          [covers, `${covers} 张封面`],
          [ideas, `${ideas} 组发布备选`],
          [activities, `${activities} 条平台活动`],
        ],
        '、',
      ),
  },
  en: {
    wrongProject: "This Editor process isn't serving this project",
    textError: (text: string | number | null | undefined, error: string | number | null | undefined) =>
      `${text} (${error})`,
    rendering: (rendering: string | number | null | undefined) => `Editor is rendering (${rendering}). Stop it first`,
    detached: (rendering: string) => `Editor is rendering (${rendering}). Try again when it finishes`,
    cacheFailed: "Couldn't delete Editor's cache",
    recordsFailed: "Couldn't delete Editor's render records",
    publishing: (covers: number, ideas: number, activities: number) =>
      counted(
        [
          [covers, `${covers} cover${covers === 1 ? '' : 's'}`],
          [ideas, `${ideas} publishing option${ideas === 1 ? '' : 's'}`],
          [activities, `${activities} platform ${activities === 1 ? 'activity' : 'activities'}`],
        ],
        ', ',
      ),
  },
})
