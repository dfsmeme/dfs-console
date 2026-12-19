import { bilingual } from '@dfs/contracts'

export const devPagesCopy = bilingual({
  zh: {
    bundleFailed: (reason: string) => `界面没能预先打包，照常逐个模块加载：${reason}`,
    closed: '插件正在停止',
  },
  en: {
    bundleFailed: (reason: string) => `The interface couldn’t be prebundled, so it loads module by module: ${reason}`,
    closed: 'The plugin is stopping',
  },
})
