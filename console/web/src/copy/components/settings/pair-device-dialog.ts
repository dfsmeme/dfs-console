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
    desktopClient: '别的电脑上的桌面客户端："连接到已有的工作台"里粘贴下面的内网直连链接，或填内网地址和这个配对码',
    oneUse: '，链接和配对码只能用一次',
    pairNew: '配对新设备',
    pairDesc: '用要配对的手机或电脑扫二维码、打开链接，或输入配对码',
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
    enterOn: 'on the device you want to pair, then enter it on the "Pairing required" page',
    desktopClient:
      'Desktop client on another computer: paste the LAN direct link below into "Connect to an existing console", or enter the LAN address and this pairing code',
    oneUse: '. The link and the code work only once',
    pairNew: 'Pair new device',
    pairDesc: 'Scan the QR code, open the link, or enter the pairing code on the phone or computer you want to pair',
    generating: 'Generating…',
    regenerate: 'Generate again',
    done: 'Done',
  },
})
