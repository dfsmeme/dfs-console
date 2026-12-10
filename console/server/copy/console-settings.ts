import { bilingual } from '@dfs/contracts'

export const consoleSettingsCopy = bilingual({
  zh: {
    cantCreate: (problem: string | number | null | undefined) => `${problem}，无法新建工程`,
    general: '基础',
    language: '语言',
    newProjectsDir: '新建工程的目录',
    remoteAccess: '远程访问',
    lanDirect: '内网直连',
    lanDirectDescription:
      '给同一个家里网络或 tailnet 里的桌面客户端直连用，不经 Tailscale 的 HTTPS；打开后监听所有网卡，只收内网和 tailnet 地址来的连接',
  },
  en: {
    cantCreate: (problem: string | number | null | undefined) => `${problem}, so new projects can't be created`,
    general: 'General',
    language: 'Language',
    newProjectsDir: 'New projects folder',
    remoteAccess: 'Remote access',
    lanDirect: 'LAN direct',
    lanDirectDescription:
      'For desktop clients on the same home network or tailnet to connect directly, without Tailscale HTTPS. When on, the console listens on all network interfaces and only accepts connections from LAN and tailnet addresses',
  },
})
