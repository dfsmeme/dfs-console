import { bilingual } from '@dfs/contracts'

export const onboardingCopy = bilingual({
  zh: {
    gitSite: 'git 官网',
    nodeSite: 'Node.js 官网',
    tailscaleSite: 'Tailscale 官网',
    noGit: '未找到 git：从官网下载安装（macOS 也可在终端运行 xcode-select --install），安装后重新检查',
    oldNode: (version: string | number | null | undefined, minimum: string | number | null | undefined) =>
      `已找到 node ${version}，需要 ${minimum} 以上：从官网安装新版 LTS，或在登录 shell 的 PATH 中将新版路径移至旧版之前，安装后重新检查`,
    noNode: '未找到 node：从官网下载 LTS 版安装（自带 npm 和 npx），安装后重新检查',
    npm: 'npm 和 npx',
    nodeNoNpm: '已找到 node，未找到 npm：npm 随 Node.js 一同安装，从官网重装 Node.js 即可',
    noNpm: '未找到 npm：npm 随 Node.js 一同安装，安装 Node.js 即可',
    agents: '助手命令行',
    chooseAgent: '尚未启用助手。可添加或启用助手，也可稍后在设置中选择',
    separator: '、',
    noAgents: '未找到已启用的助手程序。在本机桌面安装后，按助手设置中的说明登录',
    noTailscale: '未找到 tailscale。如需从其他设备访问，从官网安装并登录后，在“地址和设备”中开启远程访问',
    ffmpegSite: 'ffmpeg 官网',
    noFfmpeg: (install: string | number | null | undefined) =>
      `未找到 ffmpeg（出片、转写和抽帧所需）：在终端运行 ${install}，或从官网下载，安装后重新检查`,
    browser: 'Chrome',
    browserSite: 'Chrome 官网',
    noBrowser: '未找到 Chrome 或 Chromium（截帧、检查和出片所需）：从官网下载安装，安装后重新检查',
    noGitWindows: '未找到 git：在终端运行 winget install --id Git.Git -e，或从官网下载安装，安装后重新检查',
    noNodeWindows:
      '未找到 node：在终端运行 winget install OpenJS.NodeJS.LTS，或从官网下载 LTS 版（自带 npm 和 npx），安装后重新检查',
    oldNodeWindows: (version: string | number | null | undefined, minimum: string | number | null | undefined) =>
      `已找到 node ${version}，需要 ${minimum} 以上：在终端运行 winget upgrade OpenJS.NodeJS.LTS，或从官网安装新版 LTS，安装后重新检查`,
    noTailscaleWindows:
      '未找到 tailscale。如需从其他设备访问，在终端运行 winget install tailscale.tailscale 或从官网安装。登录后在“地址和设备”中开启远程访问',
  },
  en: {
    gitSite: 'git website',
    nodeSite: 'Node.js website',
    tailscaleSite: 'Tailscale website',
    noGit:
      'git not found. Download and install from the website (on macOS, xcode-select --install also works in a terminal), then check again',
    oldNode: (version: string | number | null | undefined, minimum: string | number | null | undefined) =>
      `Found node ${version}, but ${minimum} or later is needed. Install the new LTS from the website, or put the newer one first on the login shell's PATH, then check again`,
    noNode: 'node not found. Download and install the LTS from the website (it includes npm and npx), then check again',
    npm: 'npm and npx',
    nodeNoNpm: "node was found but npm wasn't. npm comes with Node.js, so reinstall Node.js from the website",
    noNpm: 'npm not found. It comes with Node.js, so install Node.js to get it',
    agents: 'Agent command line',
    chooseAgent: 'No agents are enabled. Add or enable one now, or choose later in Settings',
    separator: ', ',
    noAgents:
      'No enabled agent was found. Install one on the host desktop, then follow its sign-in instructions in Settings',
    noTailscale:
      'tailscale not found. To use other devices, install it from the website and sign in, then turn on remote access in "Addresses & devices"',
    ffmpegSite: 'ffmpeg website',
    noFfmpeg: (install: string | number | null | undefined) =>
      `ffmpeg not found (needed to render, transcribe and grab frames). Run ${install} in a terminal or download it from the website, then check again`,
    browser: 'Chrome',
    browserSite: 'Chrome website',
    noBrowser:
      'Chrome or Chromium not found (needed to grab frames, run checks and render). Download and install it from the website, then check again',
    noGitWindows:
      'git not found. Run winget install --id Git.Git -e in a terminal or download it from the website, then check again',
    noNodeWindows:
      'node not found. Run winget install OpenJS.NodeJS.LTS in a terminal or download the LTS from the website (it includes npm and npx), then check again',
    oldNodeWindows: (version: string | number | null | undefined, minimum: string | number | null | undefined) =>
      `Found node ${version}, but ${minimum} or later is needed. Run winget upgrade OpenJS.NodeJS.LTS in a terminal or install the new LTS from the website, then check again`,
    noTailscaleWindows:
      'tailscale not found. To use other devices, run winget install tailscale.tailscale in a terminal or install it from the website, sign in, then turn on remote access in "Addresses & devices"',
  },
})
