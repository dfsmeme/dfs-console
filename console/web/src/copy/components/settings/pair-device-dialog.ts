import { bilingual } from '@dfs/contracts'

export const pairDeviceDialogCopy = bilingual({
  zh: {
    qr: '配对链接的二维码',
    link: '配对链接',
    copyLink: '复制配对链接',
    openAfter: '配对后的访问地址',
    code: '配对码',
    copyCode: '复制配对码',
    codeHint: '在待配对设备上打开地址，在“需要配对”页输入配对码',
    expired: '配对链接和配对码已过期',
    pairNew: '配对新设备',
    generating: '正在生成…',
    regenerate: '重新生成',
    done: '完成',
  },
  en: {
    qr: 'QR code for the pairing link',
    link: 'Pairing link',
    copyLink: 'Copy pairing link',
    openAfter: 'Address after pairing',
    code: 'Pairing code',
    copyCode: 'Copy pairing code',
    codeHint: 'Open the address on the target device and enter the code on the “Pairing required” page',
    expired: 'The pairing link and code have expired',
    pairNew: 'Pair new device',
    generating: 'Generating…',
    regenerate: 'Generate again',
    done: 'Done',
  },
})
