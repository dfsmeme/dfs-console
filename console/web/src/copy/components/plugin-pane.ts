import { bilingual } from '@dfs/contracts'

export const pluginPaneCopy = bilingual({
  zh: {
    unknownReason: '原因未知',
    loadFailed: (title: string | number | null | undefined) => `${title}读取失败`,
    blank: (value: string | number | null | undefined) => `等待 ${value} 秒仍为空白`,
    reload: '重新载入',
    noPlugins: '没有可用的插件',
    startingName: (name: string | number | null | undefined) => `正在启动${name}…`,
    openingName: (name: string | number | null | undefined) => `正在打开${name}…`,
    crashed: (name: string | number | null | undefined) => `${name}异常停止`,
    stopped: (name: string | number | null | undefined) => `${name}已停止`,
    starting: '正在启动…',
    restart: (name: string | number | null | undefined) => `重启${name}`,
    start: (name: string | number | null | undefined) => `启动${name}`,
  },
  en: {
    unknownReason: 'Unknown reason',
    loadFailed: (title: string | number | null | undefined) => `Couldn't load ${title}`,
    blank: (value: string | number | null | undefined) => `Still blank after ${value} seconds`,
    reload: 'Reload',
    noPlugins: 'No plugins available',
    startingName: (name: string | number | null | undefined) => `Starting ${name}…`,
    openingName: (name: string | number | null | undefined) => `Opening ${name}…`,
    crashed: (name: string | number | null | undefined) => `${name} stopped unexpectedly`,
    stopped: (name: string | number | null | undefined) => `${name} stopped`,
    starting: 'Starting…',
    restart: (name: string | number | null | undefined) => `Restart ${name}`,
    start: (name: string | number | null | undefined) => `Start ${name}`,
  },
})
