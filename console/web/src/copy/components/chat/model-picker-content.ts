import { bilingual } from '@dfs/contracts'

export const modelPickerContentCopy = bilingual({
  zh: {
    disabled: (name: string | number | null | undefined) => `${name} 已停用`,
    checking: (name: string | number | null | undefined) => `正在检查 ${name}…`,
    notInstalled: (name: string | number | null | undefined) => `本机未安装 ${name}`,
    signedOut: (name: string | number | null | undefined) => `${name} 未登录`,
    noModels: (name: string | number | null | undefined) => `${name} 暂无可选模型`,
    locked: (locked: string | number | null | undefined, provider: string | number | null | undefined) =>
      `此会话使用 ${locked}，开始后无法更换 provider；使用 ${provider} 需新建会话`,
    favoritesAndProviders: '收藏和 provider',
    favorites: '收藏',
    providerDisabled: (provider: string | number | null | undefined) => `${provider}：已停用`,
    providerProblem: (provider: string | number | null | undefined, problem: string | number | null | undefined) =>
      `${provider}：${problem}`,
    unfavoriteName: (name: string | number | null | undefined) => `取消收藏 ${name}`,
    favoriteName: (name: string | number | null | undefined) => `收藏 ${name}`,
    sep: '，',
    selected: '当前选择',
    unfavorite: '取消收藏',
    favorite: '收藏',
    noMatch: '没有匹配的模型',
    noFavorites: '暂无收藏的模型',
    searchPlaceholder: '搜索模型…',
    search: '搜索模型',
  },
  en: {
    disabled: (name: string | number | null | undefined) => `${name} is turned off`,
    checking: (name: string | number | null | undefined) => `Checking ${name}…`,
    notInstalled: (name: string | number | null | undefined) => `${name} isn't installed on this computer`,
    signedOut: (name: string | number | null | undefined) => `${name} isn't signed in`,
    noModels: (name: string | number | null | undefined) => `${name} has no models to choose yet`,
    locked: (locked: string | number | null | undefined, provider: string | number | null | undefined) =>
      `This chat uses ${locked}, and the provider can't change once it starts. Start a new chat to use ${provider}`,
    favoritesAndProviders: 'Favorites and providers',
    favorites: 'Favorites',
    providerDisabled: (provider: string | number | null | undefined) => `${provider}: turned off`,
    providerProblem: (provider: string | number | null | undefined, problem: string | number | null | undefined) =>
      `${provider}: ${problem}`,
    unfavoriteName: (name: string | number | null | undefined) => `Unfavorite ${name}`,
    favoriteName: (name: string | number | null | undefined) => `Favorite ${name}`,
    sep: ', ',
    selected: 'Selected',
    unfavorite: 'Unfavorite',
    favorite: 'Favorite',
    noMatch: 'No matching models',
    noFavorites: 'No favorite models yet',
    searchPlaceholder: 'Search models…',
    search: 'Search models',
  },
})
