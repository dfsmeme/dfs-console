import { bilingual } from '@dfs/contracts'

export const pairingCopy = bilingual({
  zh: {
    local: '本机',
    tailnet: 'Tailscale',
    tailnetDirect: 'Tailscale 直连',
    lan: '内网直连',
    thisComputer: '只在这台电脑上用',
    browser: '手机和别的电脑的浏览器用',
    desktopClient: '只给桌面客户端用',
    ok: '能用',
    off: '关着',
    busy: '配置中',
    problem: '有问题',
    expiry: (time: string | number | null | undefined) => `10 分钟内有效（到 ${time}）`,
  },
  en: {
    local: 'This computer',
    tailnet: 'Tailscale',
    tailnetDirect: 'Tailscale direct',
    lan: 'LAN direct',
    thisComputer: 'Only on this computer',
    browser: 'Browsers on phones and other computers',
    desktopClient: 'Desktop clients only',
    ok: 'Available',
    off: 'Off',
    busy: 'Setting up',
    problem: 'Problem',
    expiry: (time: string | number | null | undefined) => `Valid for 10 minutes (until ${time})`,
  },
})
