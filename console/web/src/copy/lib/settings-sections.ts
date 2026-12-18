import { bilingual } from '@dfs/contracts'

export const settingsSectionsCopy = bilingual({
  zh: {
    console: '工作台',
    agents: '助手',
    plugins: '插件',
    general: '基础',
    onboarding: '上手检查',
    updates: '更新',
    localService: '本机服务',
    storage: '存储',
    devices: '地址和设备',
    remote: '电脑与远程项目',
    about: '关于',
    agentInstructions: '给助手的说明',
    needsAction: '需处理',
    updating: '正在更新…',
    updatingName: (name: string | number | null | undefined) => `${name} 正在更新`,
    hasUpdate: '有更新',
    updateTip: (name: string | number | null | undefined, latest: string | number | null | undefined) =>
      `${name} 有新版本${latest}`,
  },
  en: {
    console: 'Console',
    agents: 'Agents',
    plugins: 'Plugins',
    general: 'General',
    onboarding: 'Onboarding checks',
    updates: 'Updates',
    localService: 'Local service',
    remote: 'Computers',
    storage: 'Storage',
    devices: 'Addresses & devices',
    about: 'About',
    agentInstructions: 'Agent instructions',
    needsAction: 'Needs attention',
    updating: 'Updating…',
    updatingName: (name: string | number | null | undefined) => `${name} is updating`,
    hasUpdate: 'Update',
    updateTip: (name: string | number | null | undefined, latest: string | number | null | undefined) =>
      `${name} has a new version${latest}`,
  },
})
