import { bilingual } from '@dfs/contracts'

export const settingsNavCopy = bilingual({
  zh: {
    pluginSectionsFailed: '插件分区读取失败：',
    loadFailed: '读取失败',
    retry: '重试',
    loading: '正在读取…',
    sections: '设置的分区',
  },
  en: {
    pluginSectionsFailed: "Couldn't load plugin sections: ",
    loadFailed: "Couldn't load",
    retry: 'Retry',
    loading: 'Loading…',
    sections: 'Settings sections',
  },
})
