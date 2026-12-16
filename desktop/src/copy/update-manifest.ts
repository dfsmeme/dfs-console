import { bilingual } from '@dfs/contracts'

type Value = string | number | null | undefined

export const manifestCopy = bilingual({
  zh: {
    olderVersion: (got: Value, current: Value) => `清单的 v${got} 比正在用的 v${current} 旧`,
    badFeed: '清单地址要以 /latest/download/update-v1.json 结尾',
    foreignUrl: (name: Value) => `${name} 的地址不在这个版本的发布下`,
    duplicatePackage: (key: Value) => `${key} 有两个安装包`,
  },
  en: {
    olderVersion: (got: Value, current: Value) => `manifest v${got} is older than running v${current}`,
    badFeed: 'Manifest URL must end with /latest/download/update-v1.json',
    foreignUrl: (name: Value) => `${name} URL is outside this release`,
    duplicatePackage: (key: Value) => `${key} has two packages`,
  },
})
