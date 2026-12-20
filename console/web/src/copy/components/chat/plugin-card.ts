import { bilingual } from '@dfs/contracts'

export const pluginCardCopy = bilingual({
  zh: {
    loading: '正在载入…',
    notInstalled: '插件未安装',
    noWindow: '不支持此窗口',
    starting: '正在启动',
    crashed: (name: string | number | null | undefined) => `${name}异常停止`,
    stopped: (name: string | number | null | undefined) => `${name}已停止`,
    restart: (name: string | number | null | undefined) => `重启${name}`,
    start: (name: string | number | null | undefined) => `启动${name}`,
  },
  en: {
    loading: 'Loading…',
    notInstalled: 'Plugin not installed',
    noWindow: ' doesn’t support this window',
    starting: 'Starting ',
    crashed: (name: string | number | null | undefined) => `${name} stopped unexpectedly`,
    stopped: (name: string | number | null | undefined) => `${name} stopped`,
    restart: (name: string | number | null | undefined) => `Restart ${name}`,
    start: (name: string | number | null | undefined) => `Start ${name}`,
  },
})
