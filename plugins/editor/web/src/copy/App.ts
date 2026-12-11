import { bilingual } from '@dfs/contracts'

export const appCopy = bilingual({
  zh: {
    openFailed: '打开视频工程失败',
    title: (name: string | number | null | undefined) => `${name} · 剪辑`,
    noRoot: '入口未注册根组件',
    noRegister: (entry: string | number | null | undefined) => `${entry} 已载入，但未调用 registerRoot()`,
    loadFailed: '工程代码载入失败',
    loadError: (entry: string | number | null | undefined) => `载入 ${entry} 失败`,
    editor: '剪辑',
    compileFailed: '代码编译失败，工程载入失败',
    autoReload: '修改并保存后自动重新载入',
    opening: '正在打开视频工程…',
  },
  en: {
    openFailed: "Couldn't open the video project",
    title: (name: string | number | null | undefined) => `${name} · Editor`,
    noRoot: "The entry didn't register a root component",
    noRegister: (entry: string | number | null | undefined) => `${entry} loaded, but registerRoot() wasn't called`,
    loadFailed: "Couldn't load the project code",
    loadError: (entry: string | number | null | undefined) => `Failed to load ${entry}`,
    editor: 'Editor',
    compileFailed: "Code failed to compile, so the project didn't load",
    autoReload: 'Reloads automatically after editing and saving',
    opening: 'Opening the video project…',
  },
})
