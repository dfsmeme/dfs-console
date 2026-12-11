import { bilingual } from '@dfs/contracts'

export const pairDeviceDialogCopy = bilingual({
  zh: {
    copied: '已复制',
    copy: '复制',
    qr: '配对链接的二维码',
    copyLabel: (value: string | number | null | undefined) => `复制${value}`,
    code: '配对码',
    copyCode: '复制配对码',
    openOn: '在要配对的设备上打开',
    enterOn: '，在"需要配对"页输入',
    oneUse: '，链接和配对码只能用一次',
    pairNew: '配对新设备',
    generating: '正在生成…',
    regenerate: '重新生成',
    done: '完成',
  },
  en: {
    copied: 'Copied',
    copy: 'Copy',
    qr: 'QR code for the pairing link',
    copyLabel: (value: string | number | null | undefined) => `Copy ${value}`,
    code: 'Pairing code',
    copyCode: 'Copy pairing code',
    openOn: 'Open',
    enterOn: ' on the target device, then enter it on the "Pairing required" page',
    oneUse: '. The link and the code work only once',
    pairNew: 'Pair new device',
    generating: 'Generating…',
    regenerate: 'Generate again',
    done: 'Done',
  },
})
