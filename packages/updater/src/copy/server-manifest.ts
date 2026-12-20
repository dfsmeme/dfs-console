import { bilingual } from '@dfs/contracts'

type Value = string | number | null | undefined

export const serverManifestCopy = bilingual({
  zh: {
    notServerManifest: '不是服务包的清单',
    badRelease: (release: Value) => `版本格式无效：${release}`,
    olderRelease: (got: Value, current: Value) => `通道版本 ${got} 低于当前版本 ${current}`,
    duplicatePackage: (key: Value) => `${key} 有两个服务包`,
    wrongPlatform: (want: Value, offered: Value) => `通道里没有 ${want} 的服务包（只有 ${offered || '无'}）`,
    wrongEdition: (want: Value, got: Value) => `通道服务包为 ${got} 版，与本机的 ${want} 版不匹配，未更新`,
  },
  en: {
    notServerManifest: 'not a server package manifest',
    badRelease: (release: Value) => `unreadable version: ${release}`,
    olderRelease: (got: Value, current: Value) => `channel version ${got} is older than the current version ${current}`,
    duplicatePackage: (key: Value) => `${key} has two server packages`,
    wrongPlatform: (want: Value, offered: Value) =>
      `the channel has no ${want} server package (only ${offered || 'none'})`,
    wrongEdition: (want: Value, got: Value) =>
      `the ${got} package does not match the installed ${want} edition. Update skipped`,
  },
})
