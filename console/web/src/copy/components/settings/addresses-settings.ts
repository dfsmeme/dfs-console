import { bilingual } from '@dfs/contracts'

export const addressesSettingsCopy = bilingual({
  zh: {
    port: 'HTTPS 端口',
    apply: '应用',
    reset: '恢复 443',
    use: (port: number) => `采用建议端口 ${port}`,
    invalid: '请输入 1 到 65535 之间的整数。',
    current: (port: number) => `当前端口为 ${port}。`,
    retry: '重试',
    title: '访问地址',
    identity: (tailnet: string, machine: string) => `${tailnet} · ${machine}`,
    copyAddress: (label: string) => `复制${label}地址`,
    showQr: '二维码',
    qr: (label: string) => `${label}地址的二维码`,
    loading: '正在读取地址…',
  },
  en: {
    port: 'HTTPS port',
    apply: 'Apply',
    reset: 'Restore 443',
    use: (port: number) => `Use suggested port ${port}`,
    invalid: 'Enter an integer from 1 to 65535.',
    current: (port: number) => `Current port is ${port}.`,
    retry: 'Retry',
    title: 'Addresses',
    identity: (tailnet: string, machine: string) => `${tailnet} · ${machine}`,
    copyAddress: (label: string) => `Copy ${label} address`,
    showQr: 'QR code',
    qr: (label: string) => `QR code for the ${label} address`,
    loading: 'Loading addresses…',
  },
})
