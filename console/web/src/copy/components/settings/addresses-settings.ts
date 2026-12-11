import { bilingual } from '@dfs/contracts'

export const addressesSettingsCopy = bilingual({
  zh: {
    local: '本机',
    tailscale: 'Tailscale',
    lan: '内网直连',
    identity: (tailnet: string | number | null | undefined, machine: string | number | null | undefined) =>
      `${tailnet} · ${machine}`,
    copyAddress: (label: string | number | null | undefined) => `复制${label}地址`,
    showQr: '二维码',
    qr: (label: string | number | null | undefined) => `${label}地址的二维码`,
    loading: '正在读取地址…',
  },
  en: {
    local: 'This computer',
    tailscale: 'Tailscale',
    lan: 'LAN direct',
    identity: (tailnet: string | number | null | undefined, machine: string | number | null | undefined) =>
      `${tailnet} · ${machine}`,
    copyAddress: (label: string | number | null | undefined) => `Copy ${label} address`,
    showQr: 'QR code',
    qr: (label: string | number | null | undefined) => `QR code for the ${label} address`,
    loading: 'Loading addresses…',
  },
})
