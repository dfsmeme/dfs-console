import { bilingual } from '@dfs/contracts'

export const editorCopy = bilingual({
  zh: {
    deleted: (id: string | number | null | undefined, fallback: string | number | null | undefined) =>
      `合成 ${id} 已删除，已切换到 ${fallback}`,
    missing: (id: string | number | null | undefined, fallback: string | number | null | undefined) =>
      `合成 ${id} 不存在，已打开 ${fallback}`,
    versionMismatch: (project: string | number | null | undefined) => `Remotion 版本不一致：${project}`,
    viewingSource: '正在查看原片',
    viewSource: '查看原片',
    select: '选择',
    exitSelect: '退出选择（Esc）',
    rootError: '根组件出错',
    retry: '重试',
    noCompositions: '项目中没有合成',
    noComposition: (entry: string) => `${entry} 注册的根组件中没有 <Composition>`,
    loading: '正在读取合成…',
    preparing: (id: string | number | null | undefined) => `正在准备合成 ${id}…`,
    badProps: (id: string | number | null | undefined) => `合成 ${id} 的参数解析失败`,
  },
  en: {
    deleted: (id: string | number | null | undefined, fallback: string | number | null | undefined) =>
      `Composition ${id} was deleted. Switched to ${fallback}`,
    missing: (id: string | number | null | undefined, fallback: string | number | null | undefined) =>
      `Composition ${id} doesn't exist. Opened ${fallback}`,
    versionMismatch: (project: string | number | null | undefined) => `Remotion version mismatch: ${project}`,
    viewingSource: 'Viewing source',
    viewSource: 'View source',
    select: 'Select',
    exitSelect: 'Exit selection (Esc)',
    rootError: 'Root component error',
    retry: 'Retry',
    noCompositions: 'No compositions in the project',
    noComposition: (entry: string) => `The root component registered in ${entry} has no <Composition>`,
    loading: 'Loading compositions…',
    preparing: (id: string | number | null | undefined) => `Preparing composition ${id}…`,
    badProps: (id: string | number | null | undefined) => `Couldn't parse the props of composition ${id}`,
  },
})
