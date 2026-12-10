import { bilingual } from '@dfs/contracts'

export const effectsCopy = bilingual({
  zh: {
    create: '收进效果库（助手整理）',
    curate: '整理',
    revise: '调整（助手整理）',
    edit: '负责人修改',
    restore: '退回',
    delete: '删除',
    restoredFrom: (restoredFrom: string | number | null | undefined) => `退回到第 ${restoredFrom} 版`,
    nameChange: (from: string | number | null | undefined, to: string | number | null | undefined) =>
      `名字：${from} → ${to}`,
    description: '描述',
    durationChange: (from: string | number | null | undefined, to: string | number | null | undefined) =>
      `时长：${from} → ${to} 秒`,
    buildable: '能不能做',
    addedCount: (addedCount: string | number | null | undefined) => `加 ${addedCount}`,
    removedCount: (removedCount: string | number | null | undefined) => `去 ${removedCount}`,
    changedCount: (changedCount: string | number | null | undefined) => `改 ${changedCount}`,
    code: (value: string | number | null | undefined) => `代码：${value}`,
    originals: '原件',
    demo: '演示',
    headParts: (head: string | number | null | undefined, value: string | number | null | undefined) =>
      `${head}：${value}`,
    fromOwner: '负责人交来',
    projectNamed: (project: string | number | null | undefined) => `项目「${project}」`,
    threadNamed: (thread: string | number | null | undefined) => `对话「${thread}」`,
    savedFrom: (where: string) => `从${where || '项目'}存来`,
    whereJoin: '的',
  },
  en: {
    create: 'Added to effect library (curated by agent)',
    curate: 'Curated',
    revise: 'Adjusted (curated by agent)',
    edit: 'Edited by owner',
    restore: 'Reverted',
    delete: 'Deleted',
    restoredFrom: (restoredFrom: string | number | null | undefined) => `Reverted to version ${restoredFrom}`,
    nameChange: (from: string | number | null | undefined, to: string | number | null | undefined) =>
      `Name: ${from} → ${to}`,
    description: 'Description',
    durationChange: (from: string | number | null | undefined, to: string | number | null | undefined) =>
      `Length: ${from} → ${to} seconds`,
    buildable: 'Buildable',
    addedCount: (addedCount: string | number | null | undefined) => `+${addedCount}`,
    removedCount: (removedCount: string | number | null | undefined) => `−${removedCount}`,
    changedCount: (changedCount: string | number | null | undefined) => `~${changedCount}`,
    code: (value: string | number | null | undefined) => `Code: ${value}`,
    originals: 'Originals',
    demo: 'Demo',
    headParts: (head: string | number | null | undefined, value: string | number | null | undefined) =>
      `${head}: ${value}`,
    fromOwner: 'Handed in by the owner',
    projectNamed: (project: string | number | null | undefined) => `project “${project}”`,
    threadNamed: (thread: string | number | null | undefined) => `chat “${thread}”`,
    savedFrom: (where: string) => `Saved from ${where || 'a project'}`,
    whereJoin: ', ',
  },
})
