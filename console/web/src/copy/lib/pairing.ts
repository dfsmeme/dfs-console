import { bilingual } from '@dfs/contracts'

export const pairingCopy = bilingual({
  zh: {
    tailnet: 'Tailscale 地址（手机和别的电脑用）',
    local: '本机地址（只能在这台电脑上打开）',
    lan: '内网直连地址（只给桌面客户端用）',
    expiry: (time: string | number | null | undefined) => `10 分钟内有效（到 ${time}）`,
  },
  en: {
    tailnet: 'Tailscale address (for phones and other computers)',
    local: 'Local address (opens only on this computer)',
    lan: 'LAN direct address (desktop client only)',
    expiry: (time: string | number | null | undefined) => `Valid for 10 minutes (until ${time})`,
  },
})
