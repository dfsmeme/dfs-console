import { bilingual } from '@dfs/contracts'

export const motionsCopy = bilingual({
  zh: {
    row: '动效',
    motion: (id: string | number | null | undefined) => `动效 ${id}`,
    span: (from: string | number | null | undefined, to: string | number | null | undefined) =>
      from === to ? `挂在第 ${from} 个镜头` : `挂在第 ${from}–${to} 个镜头`,
    unmarked: '样片里没有这条动效的标记',
    effect: (name: string | number | null | undefined) => `参照效果《${name}》`,
  },
  en: {
    row: 'Motions',
    motion: (id: string | number | null | undefined) => `Motion ${id}`,
    span: (from: string | number | null | undefined, to: string | number | null | undefined) =>
      from === to ? `On shot ${from}` : `On shots ${from}–${to}`,
    unmarked: 'The sample has no marker for this motion',
    effect: (name: string | number | null | undefined) => `Reference effect "${name}"`,
  },
})
