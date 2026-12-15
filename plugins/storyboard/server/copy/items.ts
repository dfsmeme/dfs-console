import { bilingual } from '@dfs/contracts'

export const itemsCopy = bilingual({
  zh: {
    styleTitle: (name: string) => `风格 · ${name}`,
    styles: (count: number) => `${count} 种`,
    noStyle: '未选',
    mainStyle: '主风格',
    brandStyle: '品牌风格',
  },
  en: {
    styleTitle: (name: string) => `Style · ${name}`,
    styles: (count: number) => `${count} styles`,
    noStyle: 'None',
    mainStyle: 'Main style',
    brandStyle: 'Brand style',
  },
})
