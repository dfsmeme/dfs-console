import { bilingual } from '@dfs/contracts'

export const climbPlanCopy = bilingual({
  zh: {
    ui: 'UI 表现',
    motion: '动效',
    alignment: '素材对齐',
    panel: (value: string | number | null | undefined, name: string | number | null | undefined) =>
      `第 ${value} 条 ${name}`,
    panels: '分镜',
    shot: (number: string | number | null | undefined) => `第 ${number} 个镜头`,
    shots: '镜头',
    seconds: (value: string | number | null | undefined) => `${value} 秒`,
    before: '前',
    after: '后',
    cut: (
      before: string | number | null | undefined,
      after: string | number | null | undefined,
      where: string | number | null | undefined,
      offset: string | number | null | undefined,
    ) => `${before} → ${after} 转场${where} ${offset} 秒`,
  },
  en: {
    ui: 'UI',
    motion: 'Motion',
    alignment: 'Material alignment',
    panel: (value: string | number | null | undefined, name: string | number | null | undefined) =>
      `Panel ${value} ${name}`,
    panels: 'Panels',
    shot: (number: string | number | null | undefined) => `Shot ${number}`,
    shots: 'Shots',
    seconds: (value: string | number | null | undefined) => `${value}s`,
    before: 'before',
    after: 'after',
    cut: (
      before: string | number | null | undefined,
      after: string | number | null | undefined,
      where: string | number | null | undefined,
      offset: string | number | null | undefined,
    ) => `${before} → ${after} transition ${where} ${offset}s`,
  },
})
