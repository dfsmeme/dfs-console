import { bilingual } from '@dfs/contracts'

type Value = string | number

export const codexPluginCopy = bilingual({
  zh: {
    title: 'DFS Console',
    short: '在 Codex 里打开视频工作台',
    description: '在 Codex 侧栏打开本机的 DFS Console 工作台，接着做选题、分镜、剪辑和出片',
    openTool:
      '打开本机的 DFS Console 视频工作台给用户看和操作，并列出项目。要直接进一个项目时给 project（项目 ID，来自返回的列表）。只打开界面，不修改项目',
    projectArg: '项目 ID，形如 prj_…，不给就打开全部项目',
    viewArg:
      '先看哪一块。不用项目：assets 素材库、styles 风格库、topics 选题。跟着项目：storyboard 分镜表（口播和画面）、shotlist 镜头表（镜头、关键帧和动效）、timeline 时间线、renders 出片',
    connectTool: '页面连接本机工作台',
    linkTool: '页面取一条打开工作台的一次性链接',
    browserTool: '页面在这台电脑的浏览器里打开工作台',
    startTool: '页面启动本机工作台',
    opened: (name: Value) => `已打开工作台「${name}」`,
    projects: '项目：',
    noProjects: '还没有项目',
    stopped: '工作台没有启动，用户可以在打开的页面里启动它',
    asleep: {
      'by-user': () => '用户停止了工作台服务，没有自动启动。请用户在打开的页面里点“启动工作台”，或打开 DFS Console',
      'background-off': () =>
        '用户关闭了“Codex 使用时自动启动”。请用户在打开的页面里点“启动工作台”，或打开 DFS Console',
      starting: () => '工作台还在启动，稍后再试一次',
      failed: (reason: Value) => `工作台没有启动：${reason}`,
    },
    outdated: '正在运行的工作台版本过旧，更新并重启后再打开',
    failed: (reason: Value) => `连不上工作台：${reason}`,
    unknownProject: (id: Value) => `没有这个项目：${id}`,
    askedSwitch: '这个对话现在用的是别的项目，面板没有换过去，正在问用户要不要切换。请用户在面板里点',
    noCodex: '没有找到 Codex。先安装 ChatGPT 桌面端或 Codex',
    codexFailed: (command: Value, detail: Value) => `${command} 失败：${detail}`,
    installed: '已装进 Codex。退出并重新打开 ChatGPT 桌面端，从侧栏的更多菜单打开 DFS Console，可固定在侧栏',
    removed: '已从 Codex 卸下，工作台和数据没有变动',
    notUpdated: 'Codex 里的插件没有换成这一版，已保留原来的。请重试',
    edited: (files: Value): string => `装在 Codex 里的这些文件被改过，或无法确认有没有改过，没有替换：\n${files}`,
    newer: 'Codex 里装的来自更新版的 DFS，没有替换。要换成这一版，用 dfs-console codex replace',
    backedUp: (dir: Value) => `原来的已备份到 ${dir}`,
    usage:
      '用法：dfs-console codex <install|replace|remove|status|background-on|background-off>  装进、备份后替换、卸下、查看 Codex 里的 DFS，开关“Codex 使用时自动启动”',
    status: {
      'no-codex': '没有找到 Codex',
      unavailable: '不可用',
      'not-installed': '未安装',
      elsewhere: '装的是另一份 DFS Console',
      disabled: '已在 Codex 里关闭',
      outdated: '要更新',
      newer: '来自更新版的 DFS',
      reopen: '待重新打开 ChatGPT 桌面端',
      idle: '已安装，Codex 暂未使用',
      connected: '已连接',
    },
    background: (on: boolean): string => `Codex 使用时自动启动：${on ? '开' : '关'}`,
  },
  en: {
    title: 'DFS Console',
    short: 'Open the video console in Codex',
    description: 'Open the local DFS Console from the Codex sidebar to work on topics, storyboards, edits and renders',
    openTool:
      'Open the local DFS Console video workspace for the user to view and operate, and list its projects. To go straight to a project, pass project (a project ID from the returned list). Only opens the interface; does not change projects',
    projectArg: 'Project ID such as prj_…; omit to open all projects',
    viewArg:
      'What to show first. Without a project: assets, styles or topics. Within a project: storyboard (panels with voiceover and visuals), shotlist (shots with keyframes and motions), timeline or renders',
    connectTool: 'Page connects to the local console',
    linkTool: 'Page gets a one-time link that opens the console',
    browserTool: 'Page opens the console in the browser on this computer',
    startTool: 'Page starts the local console',
    opened: (name: Value) => `Opened console "${name}"`,
    projects: 'Projects:',
    noProjects: 'No projects yet',
    stopped: 'The console is not running. The user can start it from the page that opened',
    asleep: {
      'by-user': () =>
        "The user stopped the console, so it wasn't started automatically. Ask the user to select Start console on the page that opened, or to open DFS Console",
      'background-off': () =>
        'The user turned off "Start automatically for Codex". Ask the user to select Start console on the page that opened, or to open DFS Console',
      starting: () => 'The console is still starting. Try again shortly',
      failed: (reason: Value) => `The console did not start: ${reason}`,
    },
    outdated: 'The running console is too old. Update and restart it, then open again',
    failed: (reason: Value) => `Can't reach the console: ${reason}`,
    unknownProject: (id: Value) => `No such project: ${id}`,
    askedSwitch:
      'This conversation works on another project, so the panel did not switch and is asking the user. Let the user choose in the panel',
    noCodex: 'Codex was not found. Install the ChatGPT desktop app or Codex first',
    codexFailed: (command: Value, detail: Value) => `${command} failed: ${detail}`,
    installed:
      'Installed in Codex. Quit and reopen the ChatGPT desktop app, then open DFS Console from the More menu in the sidebar. You can pin it',
    removed: 'Removed from Codex. The console and its data are unchanged',
    notUpdated: 'Codex did not take this version of the plugin, so the previous one was kept. Try again',
    edited: (files: Value): string =>
      `These installed files were changed, or it can't be told whether they were, so nothing was replaced:\n${files}`,
    newer:
      'The plugin in Codex came from a newer DFS, so it was not replaced. To use this version, run dfs-console codex replace',
    backedUp: (dir: Value) => `The previous files were backed up to ${dir}`,
    usage:
      'Usage: dfs-console codex <install|replace|remove|status|background-on|background-off>  Add, back up and replace, remove or check DFS in Codex, or set "Start automatically for Codex"',
    status: {
      'no-codex': 'Codex not found',
      unavailable: 'Unavailable',
      'not-installed': 'Not installed',
      elsewhere: 'Installed from another DFS Console',
      disabled: 'Turned off in Codex',
      outdated: 'Needs an update',
      newer: 'From a newer DFS',
      reopen: 'Waiting for the ChatGPT desktop app to reopen',
      idle: 'Installed, not in use by Codex',
      connected: 'Connected',
    },
    background: (on: boolean): string => `Start automatically for Codex: ${on ? 'on' : 'off'}`,
  },
})
