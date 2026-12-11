import { bilingual } from '@dfs/contracts'

export const onboardingCopy = bilingual({
  zh: {
    gitSite: 'git 官网',
    nodeSite: 'Node.js 官网',
    tailscaleSite: 'Tailscale 官网',
    noGit: '未找到 git：从官网下载安装（macOS 也可在终端运行 xcode-select --install），安装后重新检查',
    oldNode: (version: string | number | null | undefined, minimum: string | number | null | undefined) =>
      `已找到 node ${version}，HyperFrames 需要 ${minimum} 以上：从官网安装新版 LTS，或在登录 shell 的 PATH 里把新版排在前面，安装后重新检查`,
    noNode: '未找到 node：从官网下载 LTS 版安装（自带 npm 和 npx），安装后重新检查',
    npm: 'npm 和 npx',
    nodeNoNpm: '已找到 node，未找到 npm：npm 随 Node.js 一同安装，从官网重装 Node.js 即可',
    noNpm: '未找到 npm：npm 随 Node.js 一同安装，安装 Node.js 即可',
    agents: '助手的命令行',
    separator: '、',
    noAgents: '未找到可用助手：按官方说明安装其一（Claude Code、Codex、Antigravity、Pi），在终端登录后重新检查',
    noTailscale: '未找到 tailscale：要在其他设备使用时从官网安装并登录，再在"基础"里打开远程访问',
  },
  en: {
    gitSite: 'git website',
    nodeSite: 'Node.js website',
    tailscaleSite: 'Tailscale website',
    noGit:
      'git not found. Download and install from the website (on macOS, xcode-select --install also works in a terminal), then check again',
    oldNode: (version: string | number | null | undefined, minimum: string | number | null | undefined) =>
      `Found node ${version}, but HyperFrames needs ${minimum} or later. Install the new LTS from the website, or put the newer one first on the login shell's PATH, then check again`,
    noNode: 'node not found. Download and install the LTS from the website (it includes npm and npx), then check again',
    npm: 'npm and npx',
    nodeNoNpm: "node was found but npm wasn't. npm comes with Node.js, so reinstall Node.js from the website",
    noNpm: 'npm not found. It comes with Node.js, so install Node.js to get it',
    agents: 'Agent command line',
    separator: ', ',
    noAgents:
      'None found. Install one following its official guide (Claude Code, Codex, Antigravity or Pi), sign in in a terminal, then check again',
    noTailscale:
      'tailscale not found. To use other devices, install it from the website and sign in, then turn on remote access in "General"',
  },
})
