import { bilingual } from '@dfs/contracts'

export const onboardingCopy = bilingual({
  zh: {
    gitSite: 'git 官网',
    nodeSite: 'Node.js 官网',
    tailscaleSite: 'Tailscale 官网',
    gitPurpose: '新建项目时建仓库、提交；子对话的工作树、撤销一轮都靠它',
    noGit: '没找到 git：从官网下载安装（macOS 也可以在终端运行 xcode-select --install），装好后重新检查',
    nodePurpose: (minimum: string | number | null | undefined) =>
      `新建项目时跑引擎的官方命令，剪辑的预览、截帧、出片也要用，要 ${minimum} 以上；工作台自己不靠它运行`,
    oldNode: (version: string | number | null | undefined, minimum: string | number | null | undefined) =>
      `找到的 node 是 ${version}，HyperFrames 要 ${minimum} 以上：从官网装新的 LTS 版，或在登录 shell 的 PATH 里把新版排在前面，装好后重新检查`,
    noNode: '没找到 node：从官网下载 LTS 版安装（自带 npm 和 npx），装好后重新检查',
    npm: 'npm 和 npx',
    npmPurpose: '新建项目时用 npx 跑引擎的官方命令、用 npm 装依赖',
    nodeNoNpm: '找到了 node 但没找到 npm：npm 随 Node.js 一起装，从官网重新安装 Node.js 即可',
    noNpm: '没找到 npm：npm 随 Node.js 一起装，装好 Node.js 就有',
    agents: '助手的命令行',
    separator: '、',
    agentsPurpose: '对话里的助手驱动本机装的 claude、codex、agy 或 pi，至少要有一个；登录在终端里自己完成',
    noAgents: '一个都没找到：按官方说明装一个（Claude Code、Codex、Antigravity、Pi 都行），在终端里登录后重新检查',
    tailscalePurpose: '可选：在手机和别的电脑上打开这台工作台（远程访问）；只在这台电脑上用就不需要',
    noTailscale: '没找到 tailscale：要在别的设备上用时从官网安装并登录，再在"基础"里打开远程访问',
  },
  en: {
    gitSite: 'git website',
    nodeSite: 'Node.js website',
    tailscaleSite: 'Tailscale website',
    gitPurpose:
      'Creates the repository and commits when a project is created. Child chat worktrees and turn undo depend on it',
    noGit:
      'git not found. Download and install it from the website (on macOS you can also run xcode-select --install in a terminal), then check again',
    nodePurpose: (minimum: string | number | null | undefined) =>
      `Runs the engine's official commands when a project is created, and the editor's preview, frame grabs and renders need it. ${minimum} or later. The console itself doesn't need it`,
    oldNode: (version: string | number | null | undefined, minimum: string | number | null | undefined) =>
      `The node found is ${version}, but HyperFrames needs ${minimum} or later. Install the new LTS from the website, or put the newer one first on the login shell's PATH, then check again`,
    noNode: 'node not found. Download and install the LTS from the website (it includes npm and npx), then check again',
    npm: 'npm and npx',
    npmPurpose:
      "Runs the engine's official commands with npx and installs dependencies with npm when a project is created",
    nodeNoNpm: "node was found but npm wasn't. npm comes with Node.js, so reinstall Node.js from the website",
    noNpm: 'npm not found. It comes with Node.js, so install Node.js to get it',
    agents: 'Agent command line',
    separator: ', ',
    agentsPurpose:
      'The agents in chats drive the claude, codex, agy or pi installed on this machine, so at least one is needed. Sign in yourself in a terminal',
    noAgents:
      'None found. Install one following its official guide (Claude Code, Codex, Antigravity or Pi), sign in in a terminal, then check again',
    tailscalePurpose:
      'Optional: open this console from phones and other computers (remote access). Not needed if you only use this computer',
    noTailscale:
      'tailscale not found. To use other devices, install it from the website and sign in, then turn on remote access in "General"',
  },
})
