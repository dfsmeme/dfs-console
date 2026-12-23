import { bilingual } from '@dfs/contracts'

export const devicesSettingsCopy = bilingual({
  zh: {
    confirmRevokeSelf: '确认撤销本机',
    confirmRevoke: '确认撤销',
    revoke: '撤销',
    thisDevice: '本机',
    used: (time: string) => `最近使用：${time}`,
    pairedAt: (time: string) => `配对于 ${time}`,
    paired: '已配对的设备',
    loading: '正在读取…',
  },
  en: {
    confirmRevokeSelf: 'Confirm revoking this device',
    confirmRevoke: 'Confirm revoke',
    revoke: 'Revoke',
    thisDevice: 'This device',
    used: (time: string) => `Last used: ${time}`,
    pairedAt: (time: string) => `Paired ${time}`,
    paired: 'Paired devices',
    loading: 'Loading…',
  },
})
