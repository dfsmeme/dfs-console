import { bilingual } from '@dfs/contracts'

export const hyperframesAppCopy = bilingual({
  zh: {
    editor: '剪辑',
    opening: '正在打开视频工程…',
    openFailed: '打开视频工程失败',
    title: (name: string | number | null | undefined) => `${name} · 剪辑`,
  },
  en: {
    editor: 'Editor',
    opening: 'Opening the video project…',
    openFailed: "Couldn't open the video project",
    title: (name: string | number | null | undefined) => `${name} · Editor`,
  },
})
