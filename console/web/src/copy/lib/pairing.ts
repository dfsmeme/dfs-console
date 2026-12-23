import { bilingual } from '@dfs/contracts'

export const pairingCopy = bilingual({
  zh: {
    local: '本机',
    tailnet: 'Tailscale',
    tailnetDirect: 'Tailscale 直连',
    lan: '内网直连',
    thisComputer: '仅限本机',
    browser: '手机和其他电脑的浏览器',
    desktopClient: '仅限桌面客户端',
    ok: '可用',
    off: '已关闭',
    busy: '正在配置…',
    problem: '异常',
    expiry: (time: string | number | null | undefined) => `10 分钟内有效（到 ${time}），只能使用一次`,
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
    busy: 'Setting up…',
    problem: 'Error',
    expiry: (time: string | number | null | undefined) => `Single use, valid for 10 minutes (until ${time})`,
  },
})
