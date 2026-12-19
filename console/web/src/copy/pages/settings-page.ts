import { bilingual } from '@dfs/contracts'

export const settingsPageCopy = bilingual({
  zh: {
    loading: '正在读取…',
    back: '返回设置',
    settings: '设置',
    noSection: '分区不存在',
    storageFailed: '存储读取失败',
    settingsFailed: '设置读取失败',
  },
  en: {
    loading: 'Loading…',
    back: 'Back to settings',
    settings: 'Settings',
    noSection: 'Section not found',
    storageFailed: "Couldn't load storage",
    settingsFailed: "Couldn't load settings",
  },
})
