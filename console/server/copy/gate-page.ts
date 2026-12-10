import { bilingual } from '@dfs/contracts'

export const gatePageCopy = bilingual({
  zh: {
    htmlLang: 'zh-CN',
    titleSuffix: '工作台',
    howToPair: '获取配对链接',
    onPairedTitle: '在已配对的设备上生成',
    onPairedDesc:
      '打开工作台的<span class="keep">"设置 → 已配对的设备"</span>，点<span class="keep">"配对新设备"</span>，用这台设备扫二维码或打开链接',
    codeTitle: '或输入配对码',
    codeDesc: '"配对新设备"里的配对码，形如 <code>ABCD-EFGH-JKLM</code>',
    codeLabel: '配对码',
    pairButton: '配对',
    headlessTitle: '没有界面时',
    headlessDesc:
      '启动工作台时终端里打印链接和二维码；要新链接，到 <code>console</code> 目录<span class="keep">执行 <code>pnpm pair</code></span>',
    validity: '配对链接和配对码 10 分钟内有效，仅能使用一次',
    howToOpen: '怎样打开工作台',
    clientTitle: '用桌面客户端',
    clientDesc:
      '在这台电脑上装工作台的桌面程序，第一次打开时选<span class="keep">"连接到已有的工作台"</span>，填这个地址和配对码',
    tailscaleTitle: '或在浏览器里用 Tailscale 的地址',
    tailscaleDesc:
      '主机打开远程访问后，在<span class="keep">"设置 → 已配对的设备 → 配对新设备"</span>里拿 tailnet 的 HTTPS 链接',
    lanFooter: '内网直连是明文 HTTP，浏览器里用不了通知和离线缓存，也容易被同一网络里的设备看到',
    pairFailed: '配对失败',
    cantConnect: '无法连接工作台',
    noToken: '链接中没有配对码',
    clientOnlyTitle: '只给桌面客户端用',
    clientOnlyHeading: '这个地址只给桌面客户端用',
    clientOnlyDesc:
      '<span class="sentence">这是工作台的内网直连地址</span><span class="sentence">在浏览器里请用 Tailscale 的地址</span>',
    lockedTitle: '需要配对',
    lockedDesc:
      '<span class="sentence">工作台仅对已配对的设备开放</span><span class="sentence">用已配对的设备生成配对链接或配对码</span>',
    pairTitle: '配对',
    pairing: '正在配对…',
    pairingDesc: '配对完成后进入工作台',
    pairedTitle: '已配对',
    pairedHeading: '这台设备已配对',
    pairedDesc: '无需再打开配对链接',
    unused: '这个配对链接未使用，可用于其他设备',
    back: '返回工作台',
  },
  en: {
    htmlLang: 'en',
    titleSuffix: 'Console',
    howToPair: 'Get a pairing link',
    onPairedTitle: 'Create one on a paired device',
    onPairedDesc:
      'Open <span class="keep">"Settings → Paired devices"</span> in the console, click <span class="keep">"Pair new device"</span>, then scan the QR code or open the link on this device',
    codeTitle: 'Or enter a pairing code',
    codeDesc: 'The pairing code under "Pair new device", like <code>ABCD-EFGH-JKLM</code>',
    codeLabel: 'Pairing code',
    pairButton: 'Pair',
    headlessTitle: 'Without a screen',
    headlessDesc:
      'The terminal prints a link and QR code when the console starts. For a new link, run <code>pnpm pair</code> <span class="keep">in the <code>console</code> folder</span>',
    validity: 'Pairing links and codes are valid for 10 minutes and can be used once',
    howToOpen: 'How to open the console',
    clientTitle: 'Use the desktop client',
    clientDesc:
      'Install the console desktop app on this computer. On first open, choose <span class="keep">"Connect to an existing console"</span> and enter this address and a pairing code',
    tailscaleTitle: 'Or use the Tailscale address in a browser',
    tailscaleDesc:
      'After remote access is on at the host, get the tailnet HTTPS link from <span class="keep">"Settings → Paired devices → Pair new device"</span>',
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
    lockedDesc:
      '<span class="sentence">The console is only open to paired devices</span> <span class="sentence">Create a pairing link or code on a paired device</span>',
    pairTitle: 'Pair',
    pairing: 'Pairing…',
    pairingDesc: 'You’ll enter the console once pairing is done',
    pairedTitle: 'Paired',
    pairedHeading: 'This device is paired',
    pairedDesc: 'No need to open the pairing link again',
    unused: 'This pairing link wasn’t used and can pair another device',
    back: 'Back to console',
  },
})
