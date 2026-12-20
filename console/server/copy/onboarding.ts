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
    chooseAgent: '还没有开启的助手。可以按需添加或启用，也可以稍后在设置中选择。',
    separator: '、',
    noAgents: '未找到可用助手：按官方说明安装其一（Claude Code、Codex、Antigravity、Pi），在终端登录后重新检查',
    noTailscale: '未找到 tailscale：要在其他设备使用时从官网安装并登录，再在"基础"里打开远程访问',
    ffmpegSite: 'ffmpeg 官网',
    noFfmpeg: (install: string | number | null | undefined) =>
      `未找到 ffmpeg（出片、转写、抽帧要用）：在终端运行 ${install}，或从官网下载，安装后重新检查`,
    noGitWindows: '未找到 git：在终端运行 winget install --id Git.Git -e，或从官网下载安装，安装后重新检查',
    noNodeWindows:
      '未找到 node：在终端运行 winget install OpenJS.NodeJS.LTS，或从官网下载 LTS 版（自带 npm 和 npx），安装后重新检查',
    oldNodeWindows: (version: string | number | null | undefined, minimum: string | number | null | undefined) =>
      `已找到 node ${version}，HyperFrames 需要 ${minimum} 以上：在终端运行 winget upgrade OpenJS.NodeJS.LTS，或从官网装新版 LTS，安装后重新检查`,
    noAgentsWindows:
      '未找到可用助手：Windows 上用 Claude Code 或 Codex，按官方说明安装其一（如在终端运行 npm install -g @openai/codex），安装后重新检查',
    noTailscaleWindows:
      '未找到 tailscale：要在其他设备使用时在终端运行 winget install tailscale.tailscale，或从官网安装并登录，再在"基础"里打开远程访问',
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
    chooseAgent: 'No agents are enabled. Add or enable one now, or choose later in Settings.',
    separator: ', ',
    noAgents:
      'None found. Install one following its official guide (Claude Code, Codex, Antigravity or Pi), sign in in a terminal, then check again',
    noTailscale:
      'tailscale not found. To use other devices, install it from the website and sign in, then turn on remote access in "General"',
    ffmpegSite: 'ffmpeg website',
    noFfmpeg: (install: string | number | null | undefined) =>
      `ffmpeg not found (needed to render, transcribe and grab frames). Run ${install} in a terminal or download it from the website, then check again`,
    noGitWindows:
      'git not found. Run winget install --id Git.Git -e in a terminal or download it from the website, then check again',
    noNodeWindows:
      'node not found. Run winget install OpenJS.NodeJS.LTS in a terminal or download the LTS from the website (it includes npm and npx), then check again',
    oldNodeWindows: (version: string | number | null | undefined, minimum: string | number | null | undefined) =>
      `Found node ${version}, but HyperFrames needs ${minimum} or later. Run winget upgrade OpenJS.NodeJS.LTS in a terminal or install the new LTS from the website, then check again`,
    noAgentsWindows:
      'None found. On Windows, use Claude Code or Codex: install one following its official guide (for example, run npm install -g @openai/codex in a terminal), then check again',
    noTailscaleWindows:
      'tailscale not found. To use other devices, run winget install tailscale.tailscale in a terminal or install it from the website, sign in, then turn on remote access in "General"',
  },
})
