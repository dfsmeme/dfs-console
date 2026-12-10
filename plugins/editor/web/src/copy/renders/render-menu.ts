import { bilingual } from '@dfs/contracts'

export const renderMenuCopy = bilingual({
  zh: {
    storing: '正在存入素材库…',
    stopFailed: '停止失败',
    renderingTitle: (round: string | number | null | undefined, name: string | number | null | undefined) =>
      `正在出片 · 第 ${round} 轮 · ${name}`,
    stop: '停止',
    stopping: '正在停止…',
    finishing: '正在收尾，无法停止',
    handFailed: '交给助手失败',
    download: '下载成片',
    missing: (out: string | number | null | undefined) => `工程和素材库中均没有 ${out}`,
    openInAssets: '在素材库中打开',
    openFailed: '打开失败',
    retro: '复盘',
    hand: '交给助手',
    retry: '重试',
    rerender: '重新出片',
    storeFailed: (error: string | null) => `存入素材库失败：${error ?? '原因未知'}`,
  },
  en: {
    storing: 'Saving to the asset library…',
    stopFailed: "Couldn't stop",
    renderingTitle: (round: string | number | null | undefined, name: string | number | null | undefined) =>
      `Rendering · round ${round} · ${name}`,
    stop: 'Stop',
    stopping: 'Stopping…',
    finishing: "Finishing, can't stop",
    handFailed: "Couldn't hand to the agent",
    download: 'Download video',
    missing: (out: string | number | null | undefined) => `${out} isn't in the project or the asset library`,
    openInAssets: 'Open in Assets',
    openFailed: "Couldn't open",
    retro: 'Retrospective',
    hand: 'Hand to agent',
    retry: 'Retry',
    rerender: 'Render again',
    storeFailed: (error: string | null) => `Couldn't save to the asset library: ${error ?? 'unknown reason'}`,
  },
})
