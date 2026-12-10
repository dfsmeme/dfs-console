import { bilingual } from '@dfs/contracts'

export const pairCopy = bilingual({
  zh: {
    moved: (moved: string | number | null | undefined) => `挪到新目录：${moved}`,
    header: '新的配对链接，10 分钟内有效，只能用一次：',
    local: '本机',
    tailnet: (message: string | number | null | undefined) => `tailnet：${message}`,
    tailnetPending: 'tailnet：还没有发布到 tailnet，在设置页打开远程访问或重启工作台时会配置 tailscale serve。',
  },
  en: {
    moved: (moved: string | number | null | undefined) => `Moved to a new folder: ${moved}`,
    header: 'New pairing link, valid for 10 minutes and usable once:',
    local: 'This machine',
    tailnet: (message: string | number | null | undefined) => `tailnet: ${message}`,
    tailnetPending:
      'tailnet: not published to the tailnet yet. tailscale serve is configured when you turn on remote access in Settings or restart the console.',
  },
})
