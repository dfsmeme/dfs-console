import { bilingual } from '@dfs/contracts'

export const settingsPageCopy = bilingual({
  zh: {
    pluginSectionsFailed: '插件分区读取失败：',
    loadFailed: '读取失败',
    retry: '重试',
    loading: '正在读取…',
    sections: '设置的分区',
    back: '返回设置',
    settings: '设置',
    noSection: '分区不存在',
    storageFailed: '存储读取失败',
    settingsFailed: '设置读取失败',
  },
  en: {
    pluginSectionsFailed: "Couldn't load plugin sections: ",
    loadFailed: "Couldn't load",
    retry: 'Retry',
    loading: 'Loading…',
    sections: 'Settings sections',
    back: 'Back to settings',
    settings: 'Settings',
    noSection: 'Section not found',
    storageFailed: "Couldn't load storage",
    settingsFailed: "Couldn't load settings",
  },
})
