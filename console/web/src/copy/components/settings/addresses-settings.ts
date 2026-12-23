import { bilingual } from '@dfs/contracts'

export const addressesSettingsCopy = bilingual({
  zh: {
    title: '访问地址',
    identity: (tailnet: string, machine: string) => `${tailnet} · ${machine}`,
    copyAddress: (label: string) => `复制${label}地址`,
    showQr: '二维码',
    qr: (label: string) => `${label}地址的二维码`,
    loading: '正在读取地址…',
  },
  en: {
    title: 'Addresses',
    identity: (tailnet: string, machine: string) => `${tailnet} · ${machine}`,
    copyAddress: (label: string) => `Copy ${label} address`,
    showQr: 'QR code',
    qr: (label: string) => `QR code for the ${label} address`,
    loading: 'Loading addresses…',
  },
})
