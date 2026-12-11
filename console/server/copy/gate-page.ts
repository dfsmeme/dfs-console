import { bilingual } from '@dfs/contracts'

export const gatePageCopy = bilingual({
  zh: {
    htmlLang: 'zh-CN',
    titleSuffix: '工作台',
    howToPair: '获取配对链接',
    onPairedTitle: '在已配对的设备上生成',
    onPairedDesc:
      '打开<span class="keep">"设置 → 已配对的设备"</span>，点<span class="keep">"配对新设备"</span>，扫码或打开链接',
    codeTitle: '或输入配对码',
    codeDesc: '"配对新设备"里的配对码，如 <code>ABCD-EFGH-JKLM</code>',
    codeLabel: '配对码',
    pairButton: '配对',
    headlessTitle: '无界面时',
    headlessDesc:
      '启动时终端会打印链接和二维码；新链接在 <code>console</code> 目录<span class="keep">执行 <code>pnpm pair</code></span>',
    howToOpen: '打开工作台',
    clientTitle: '使用桌面客户端',
    clientDesc: '安装桌面程序，首次打开选<span class="keep">"连接到已有的工作台"</span>，填这个地址和配对码',
    tailscaleTitle: '或在浏览器用 Tailscale 地址',
    tailscaleDesc:
      '主机开启远程访问后，在<span class="keep">"设置 → 已配对的设备 → 配对新设备"</span>获取 tailnet HTTPS 链接',
    lanFooter: '内网直连使用明文 HTTP，浏览器无法使用通知和离线缓存，流量对同网络设备可见',
    pairFailed: '配对失败',
    cantConnect: '无法连接工作台',
    noToken: '链接中没有配对码',
    clientOnlyTitle: '只给桌面客户端用',
    clientOnlyHeading: '这个地址只给桌面客户端用',
    clientOnlyDesc:
      '<span class="sentence">这是工作台的内网直连地址</span><span class="sentence">在浏览器里请用 Tailscale 的地址</span>',
    lockedTitle: '需要配对',
    pairTitle: '配对',
    pairing: '正在配对…',
    pairingDesc: '配对完成后进入工作台',
    pairedTitle: '已配对',
    pairedHeading: '这台设备已配对',
    unused: '这个配对链接未使用，可用于其他设备',
    back: '返回工作台',
  },
  en: {
    htmlLang: 'en',
    titleSuffix: 'Console',
    howToPair: 'Get a pairing link',
    onPairedTitle: 'Create one on a paired device',
    onPairedDesc:
      'Open <span class="keep">"Settings → Paired devices"</span>, click <span class="keep">"Pair new device"</span>, then scan or open the link',
    codeTitle: 'Or enter a pairing code',
    codeDesc: 'Pairing code under "Pair new device", e.g. <code>ABCD-EFGH-JKLM</code>',
    codeLabel: 'Pairing code',
    pairButton: 'Pair',
    headlessTitle: 'Headless',
    headlessDesc:
      'Printed in the terminal at startup; for a new link, run <code>pnpm pair</code> <span class="keep">in <code>console</code></span>',
    howToOpen: 'Open the console',
    clientTitle: 'Use the desktop client',
    clientDesc:
      'Install the desktop app, choose <span class="keep">"Connect to an existing console"</span>, and enter this address and code',
    tailscaleTitle: 'Or use the Tailscale address in a browser',
    tailscaleDesc:
      'With remote access on, copy the tailnet HTTPS link from <span class="keep">"Settings → Paired devices → Pair new device"</span>',
    lanFooter:
      'LAN direct is plain HTTP. Browsers can’t use notifications or the offline cache on it, and devices on the same network can see the traffic',
    pairFailed: 'Pairing failed',
    cantConnect: 'Can’t connect to the console',
    noToken: 'The link has no pairing code',
    clientOnlyTitle: 'Desktop clients only',
    clientOnlyHeading: 'This address is for desktop clients only',
    clientOnlyDesc:
      '<span class="sentence">This is the console’s LAN direct address</span> <span class="sentence">In a browser, use the Tailscale address</span>',
    lockedTitle: 'Pairing required',
    pairTitle: 'Pair',
    pairing: 'Pairing…',
    pairingDesc: 'Entering the console once pairing finishes',
    pairedTitle: 'Paired',
    pairedHeading: 'This device is paired',
    unused: 'This pairing link wasn’t used and can pair another device',
    back: 'Back to console',
  },
})
