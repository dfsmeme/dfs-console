import { bilingual } from '@dfs/contracts'

export const notesCopy = bilingual({
  zh: {
    notFolder: '这个目录不存在',
    tooWide: '不能授权整个磁盘，请选择资料库目录',
    tooMany: (count: number) => `最多授权 ${count} 个目录`,
    notAllowed: '负责人还没有授权 Obsidian 资料库，不能读取',
    needQuery: '请给出要查的词',
    missing: (note: string) => `授权的目录里没有 ${note}`,
  },
  en: {
    notFolder: 'This folder does not exist',
    tooWide: 'A whole disk cannot be authorized. Choose the vault folder',
    tooMany: (count: number) => `At most ${count} folders can be authorized`,
    notAllowed: 'The owner has not authorized an Obsidian vault, so it cannot be read',
    needQuery: 'Give words to search for',
    missing: (note: string) => `${note} is not in the authorized folders`,
  },
})
