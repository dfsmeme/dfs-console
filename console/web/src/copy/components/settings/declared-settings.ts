import { bilingual } from '@dfs/contracts'

export const declaredSettingsCopy = bilingual({
  zh: {
    restartPending: (pending: number) => `重启插件后生效：${pending} 个项目的插件仍在使用旧值`,
    restarting: '正在重启',
    restartPlugin: '重启插件',
    loadFailed: '此分区的设置读取失败',
  },
  en: {
    restartPending: (pending: number) =>
      `Takes effect after the plugin restarts. ${pending} ${pending === 1 ? 'project' : 'projects'} still ${pending === 1 ? 'uses' : 'use'} the old value`,
    restarting: 'Restarting',
    restartPlugin: 'Restart plugin',
    loadFailed: "Couldn't load the settings for this section",
  },
})
