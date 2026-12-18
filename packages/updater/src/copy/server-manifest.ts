import { bilingual } from '@dfs/contracts'

type Value = string | number | null | undefined

export const serverManifestCopy = bilingual({
  zh: {
    notServerManifest: '不是服务包的清单',
    badRelease: (release: Value) => `版本看不懂：${release}`,
    olderRelease: (got: Value, current: Value) => `通道里的 ${got} 比正在用的 ${current} 旧`,
    duplicatePackage: (key: Value) => `${key} 有两个服务包`,
    wrongPlatform: (want: Value, offered: Value) => `通道里没有 ${want} 的服务包（只有 ${offered || '无'}）`,
    wrongEdition: (want: Value, got: Value) => `通道里的服务包是 ${got} 版，这台装的是 ${want} 版，不换`,
  },
  en: {
    notServerManifest: 'not a server package manifest',
    badRelease: (release: Value) => `unreadable version: ${release}`,
    olderRelease: (got: Value, current: Value) => `${got} in the channel is older than running ${current}`,
    duplicatePackage: (key: Value) => `${key} has two server packages`,
    wrongPlatform: (want: Value, offered: Value) =>
      `the channel has no ${want} server package (only ${offered || 'none'})`,
    wrongEdition: (want: Value, got: Value) =>
      `the server package in the channel is the ${got} edition, but this host runs the ${want} edition; not switching`,
  },
})
