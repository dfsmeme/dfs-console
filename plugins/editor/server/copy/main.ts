import { bilingual } from '@dfs/contracts'

export const mainCopy = bilingual({
  zh: {
    usage: '用法：pnpm dev --repo <视频工程目录> [--port <端口>] [--base <路径前缀>]',
    toolsHosted: '剪辑：给助手的工具只在由工作台启动时提供',
    notRemotion: '项目不是 Remotion 项目，或者还没有项目目录',
    settingsInConsole: '请在工作台中修改设置',
    failed: (message: string | number | null | undefined) => `剪辑：${message}`,
    listNeedConsole: '在工作台中打开剪辑后可读取合成列表',
    notProject: (dir: string | number | null | undefined) => `项目目录不是 ${dir}`,
    rootSizeFailed: 'index.html 根合成的宽高（data-width、data-height）读取失败',
    rootOf: (dir: string | number | null | undefined) => `HyperFrames 工程 ${dir} 的根合成 index.html`,
    pageOf: (dir: string | number | null | undefined) => `工程 ${dir} 的 index.html`,
    cantOpen: (dir: string | number | null | undefined) => `无法打开 Remotion 工程 ${dir}`,
    noBoard: (error: string | number | null | undefined) => `分镜读取失败（${error}），镜头只显示代码名称`,
    cwdFailed: (message: string | number | null | undefined) => `问工作台这个会话的工作目录失败：${message}`,
    needObject: '要给一个 JSON 对象',
    usePost: '用 POST',
    needAction: '要给 projectId 和 action（check、apply）',
    portTaken: (port: string | number | null | undefined) => `剪辑：端口 ${port} 已被占用，用 PORT 换一个`,
    url: (
      host: string | number | null | undefined,
      port: string | number | null | undefined,
      base: string | number | null | undefined,
      token: string | number | null | undefined,
    ) => `剪辑：http://${host}:${port}${base}?token=${token}`,
    hosted: (port: string | number | null | undefined, base: string | number | null | undefined) =>
      `剪辑：由工作台启动，端口 ${port}，前缀 ${base}`,
    problem: (value: string | number | null | undefined, problem: string | number | null | undefined) =>
      `${value}：${problem}`,
    project: (dir: string | number | null | undefined, engine: string | number | null | undefined) =>
      `工程：${dir}（${engine}）`,
  },
  en: {
    usage: 'Usage: pnpm dev --repo <video project dir> [--port <port>] [--base <path prefix>]',
    toolsHosted: 'Editor: agent tools are only offered when started by the console',
    notRemotion: "The project isn't Remotion, or there's no project yet",
    settingsInConsole: 'Change settings in the console',
    failed: (message: string | number | null | undefined) => `Editor: ${message}`,
    listNeedConsole: 'Open Editor in the console to read the composition list',
    notProject: (dir: string | number | null | undefined) => `The video project directory isn't ${dir}`,
    rootSizeFailed: "Couldn't read the width and height (data-width, data-height) of the index.html root composition",
    rootOf: (dir: string | number | null | undefined) => `Root composition index.html of HyperFrames project ${dir}`,
    pageOf: (dir: string | number | null | undefined) => `index.html of project ${dir}`,
    cantOpen: (dir: string | number | null | undefined) => `Can't open the Remotion project ${dir}`,
    noBoard: (error: string | number | null | undefined) =>
      `Couldn't get the storyboard (${error}). Shots use only the names in the code`,
    cwdFailed: (message: string | number | null | undefined) =>
      `Couldn't ask the console for this chat's working directory: ${message}`,
    needObject: 'A JSON object is required',
    usePost: 'Use POST',
    needAction: 'projectId and action (check, apply) are required',
    portTaken: (port: string | number | null | undefined) => `Editor: port ${port} is in use. Set PORT to change it`,
    url: (
      host: string | number | null | undefined,
      port: string | number | null | undefined,
      base: string | number | null | undefined,
      token: string | number | null | undefined,
    ) => `Editor: http://${host}:${port}${base}?token=${token}`,
    hosted: (port: string | number | null | undefined, base: string | number | null | undefined) =>
      `Editor: started by the console, port ${port}, prefix ${base}`,
    problem: (value: string | number | null | undefined, problem: string | number | null | undefined) =>
      `${value}: ${problem}`,
    project: (dir: string | number | null | undefined, engine: string | number | null | undefined) =>
      `Project: ${dir} (${engine})`,
  },
})
