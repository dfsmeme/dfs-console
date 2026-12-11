import { bilingual } from '@dfs/contracts'

export const serviceCopy = bilingual({
  zh: {
    noProject: '缺少项目 ID，请在工作台中打开或先添加到工作台',
    nothingToUndo: '没有可撤销的操作',
    elsewhere: '分镜已在别处修改',
    stylesNotRead: '风格库尚未读取',
    stillCurating: (id: string | number | null | undefined) => `「${id}」还在整理中，整理完才能挑成主风格、另挂`,
    mainNotMigrated: (message: string | number | null | undefined) => `主风格没有迁成，下次再试：${message}`,
    noShot: (id: string | number | null | undefined) => `分镜表中不存在镜头 ${id}`,
    layersChanged: (id: string | number | null | undefined) =>
      `镜头 ${id} 叠的风格在你做的时候变了，都没有标：用 get_panels 看现在的，改完再标`,
    assetDeleted: (name: string | number | null | undefined) => `素材库中已删除：${name}`,
    notInProject: (path: string | number | null | undefined) => `项目中不存在：${path}`,
    notInMaterials: (id: string | number | null | undefined) => `关联素材中不存在：${id}`,
    notYet: (what: string | number | null | undefined) => `暂无：${what}`,
    grabFailed: (message: string | number | null | undefined) => `截图失败：${message}`,
    shot: (index: string | number | null | undefined) => `镜头 ${index}`,
    changesOf: (label: string | number | null | undefined, value: string | number | null | undefined) =>
      `${label}的${value}`,
    labelLine: (label: string | number | null | undefined, line: string | number | null | undefined) =>
      `${label}，${line}`,
    notBuiltOf: (label: string | number | null | undefined) => `${label}未制作`,
    notBuilt: (label: string | number | null | undefined) => `${label}：未制作`,
    visual: (visual: string | number | null | undefined) => `画面描述：${visual}`,
    notes: (notes: string | number | null | undefined) => `备注：${notes}`,
    agentOnly: '标记已制作只能由助手用工具做',
    saveFailed: (ELSEWHERE: string | number | null | undefined) => `保存失败：${ELSEWHERE}`,
    readLatest: (error: string | number | null | undefined) => `${error}，先用 get_panels 读取最新内容`,
    saveFailedRead: (ELSEWHERE: string | number | null | undefined) =>
      `保存失败：${ELSEWHERE}，先用 get_panels 读取最新内容`,
    noShotVersion: (id: string | number | null | undefined, version: string | number | null | undefined) =>
      `镜头 ${id} 不存在第 ${version} 版`,
    noPanelVersion: (id: string | number | null | undefined, version: string | number | null | undefined) =>
      `分镜 ${id} 不存在第 ${version} 版`,
    restoreVersion: '恢复版本',
    undoFailed: (ELSEWHERE: string | number | null | undefined) => `撤销失败：${ELSEWHERE}`,
    undone: (label: string | number | null | undefined) => `已撤销：${label}`,
    boardLabel: '整份',
    idReused: (value: string | number | null | undefined) =>
      `无法撤销：${value} 在本轮中删除后 ID 已被重新使用，请先删除现有的再撤销`,
    changedAfter: (value: string | number | null | undefined) => `本轮之后 ${value} 又有修改，需确认后撤销`,
    undoRetry: (ELSEWHERE: string | number | null | undefined) => `撤销失败：${ELSEWHERE}，请重新撤销`,
    voiceover: (text: string, seconds: number | null) => `口播：${text || (seconds ? `没有，${seconds} 秒` : '没有')}`,
    undoChangedAfter: (items: string) => `撤销失败：${items || '此处'}之后又有修改`,
  },
  en: {
    noProject: 'Missing project ID. Open it in the console or add it to the console first',
    nothingToUndo: 'Nothing to undo',
    elsewhere: 'The storyboard was changed elsewhere',
    stylesNotRead: "The style library hasn't been read yet",
    stillCurating: (id: string | number | null | undefined) =>
      `"${id}" is still being curated. It can be picked as the main style or attached only after curation`,
    mainNotMigrated: (message: string | number | null | undefined) =>
      `The main style wasn't migrated. Will retry next time: ${message}`,
    noShot: (id: string | number | null | undefined) => `Shot ${id} isn't in the storyboard`,
    layersChanged: (id: string | number | null | undefined) =>
      `The styles layered on shot ${id} changed while you worked. Nothing marked. Read the current ones with get_panels, edit, then mark again`,
    assetDeleted: (name: string | number | null | undefined) => `Deleted from the asset library: ${name}`,
    notInProject: (path: string | number | null | undefined) => `Not in the project: ${path}`,
    notInMaterials: (id: string | number | null | undefined) => `Not in the linked materials: ${id}`,
    notYet: (what: string | number | null | undefined) => `Not yet: ${what}`,
    grabFailed: (message: string | number | null | undefined) => `Couldn't take a screenshot: ${message}`,
    shot: (index: string | number | null | undefined) => `Shot ${index}`,
    changesOf: (label: string | number | null | undefined, value: string | number | null | undefined) =>
      `${label}: ${value}`,
    labelLine: (label: string | number | null | undefined, line: string | number | null | undefined) =>
      `${label}, ${line}`,
    notBuiltOf: (label: string | number | null | undefined) => `${label} not built`,
    notBuilt: (label: string | number | null | undefined) => `${label}: not built`,
    visual: (visual: string | number | null | undefined) => `Visual description: ${visual}`,
    notes: (notes: string | number | null | undefined) => `Notes: ${notes}`,
    agentOnly: 'Only the agent can mark as built, using its tools',
    saveFailed: (ELSEWHERE: string | number | null | undefined) => `Couldn't save: ${ELSEWHERE}`,
    readLatest: (error: string | number | null | undefined) => `${error}. Read the latest with get_panels first`,
    saveFailedRead: (ELSEWHERE: string | number | null | undefined) =>
      `Couldn't save: ${ELSEWHERE}. Read the latest with get_panels first`,
    noShotVersion: (id: string | number | null | undefined, version: string | number | null | undefined) =>
      `Shot ${id} has no version ${version}`,
    noPanelVersion: (id: string | number | null | undefined, version: string | number | null | undefined) =>
      `Panel ${id} has no version ${version}`,
    restoreVersion: 'Restore version',
    undoFailed: (ELSEWHERE: string | number | null | undefined) => `Couldn't undo: ${ELSEWHERE}`,
    undone: (label: string | number | null | undefined) => `Undone: ${label}`,
    boardLabel: 'The whole storyboard',
    idReused: (value: string | number | null | undefined) =>
      `Can't undo: the IDs of ${value} deleted in this round have been reused. Delete the current ones first, then undo`,
    changedAfter: (value: string | number | null | undefined) =>
      `${value} changed after this round. Confirm before undoing`,
    undoRetry: (ELSEWHERE: string | number | null | undefined) => `Couldn't undo: ${ELSEWHERE}. Undo again`,
    voiceover: (text: string, seconds: number | null) =>
      `Voiceover: ${text || (seconds ? `none, ${seconds}s` : 'none')}`,
    undoChangedAfter: (items: string) => `Couldn't undo: ${items || 'this spot'} changed afterwards`,
  },
})
