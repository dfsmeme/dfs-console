import { bilingual } from '@dfs/contracts'

export const panelRulerCopy = bilingual({
  zh: {
    openFailed: '打开分镜失败',
    spanDuration: (fps: string | number | null | undefined, fps2: string | number | null | undefined) =>
      `${fps}（${fps2}）`,
    jumpStart: (title: string | number | null | undefined) => `${title}，跳到开头`,
    zoomTo: (title: string | number | null | undefined) => `${title}，放大到这一段`,
    motions: (count: number) => `${count} 条`,
  },
  en: {
    openFailed: "Couldn't open the storyboard",
    spanDuration: (fps: string | number | null | undefined, fps2: string | number | null | undefined) =>
      `${fps} (${fps2})`,
    jumpStart: (title: string | number | null | undefined) => `${title}, jump to start`,
    zoomTo: (title: string | number | null | undefined) => `${title}, zoom to this part`,
    motions: (count: number) => (count === 1 ? '1 motion' : `${count} motions`),
  },
})
