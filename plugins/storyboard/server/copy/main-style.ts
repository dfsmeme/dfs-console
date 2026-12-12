import { bilingual } from '@dfs/contracts'

export const mainStyleCopy = bilingual({
  zh: {
    looks: (names: string | number | null | undefined) => `原来整份还挂着这几条风格：${names}`,
    name: (name: string | number | null | undefined) => `《${name}》`,
    separator: '、',
  },
  en: {
    looks: (names: string | number | null | undefined) =>
      `Styles that were also attached to the whole storyboard: ${names}`,
    name: (name: string | number | null | undefined) => `"${name}"`,
    separator: ', ',
  },
})
