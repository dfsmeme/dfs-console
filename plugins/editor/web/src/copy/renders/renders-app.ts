import { bilingual } from '@dfs/contracts'

export const rendersAppCopy = bilingual({
  zh: {
    remoteNote: (machine: string) => `在 ${machine} 上出片，成片留在那台`,
    rendering: (name: string | number | null | undefined) => `正在出片：${name}`,
    noProject: '未指定项目，需在剪辑中指定项目目录后再出片',
    noAssets: '素材库当前不可用，新成片只保存在工程中',
    render: '出片',
    noRecords: '暂无出片记录',
    noSelection: '未选中出片记录',
    publishNeedsFilm: '暂无成功的成片，先出片再准备封面和发布内容',
    title: (projectName: string | number | null | undefined) => `${projectName} · 出片`,
    loading: '正在读取出片记录…',
  },
  en: {
    remoteNote: (machine: string) => `Renders run on ${machine}, and the videos stay there`,
    rendering: (name: string | number | null | undefined) => `Rendering: ${name}`,
    noProject: 'No project: set the project directory in Editor before rendering',
    noAssets: 'The asset library is unavailable. New renders will be saved only in the project.',
    render: 'Render',
    noRecords: 'No render records yet',
    noSelection: 'No render record selected',
    publishNeedsFilm: 'No finished render yet. Render first, then prepare covers and publishing content',
    title: (projectName: string | number | null | undefined) => `${projectName} · Render`,
    loading: 'Loading render records…',
  },
})
