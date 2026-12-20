import { bilingual } from '@dfs/contracts'

type Value = string | number | null | undefined

export const manifestCopy = bilingual({
  zh: {
    olderVersion: (got: Value, current: Value) => `清单版本 v${got} 低于当前版本 v${current}`,
    badFeed: '清单地址要以 /latest/download/update-v1.json 结尾',
    foreignUrl: (name: Value) => `${name} 的地址不属于此版本的发布目录`,
    duplicatePackage: (key: Value) => `${key} 有两个安装包`,
  },
  en: {
    olderVersion: (got: Value, current: Value) =>
      `manifest version v${got} is older than the current version v${current}`,
    badFeed: 'Manifest URL must end with /latest/download/update-v1.json',
    foreignUrl: (name: Value) => `${name} URL is outside this release`,
    duplicatePackage: (key: Value) => `${key} has two packages`,
  },
})
