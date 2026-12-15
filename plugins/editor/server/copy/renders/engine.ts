import { bilingual } from '@dfs/contracts'

export const renderEngineCopy = bilingual({
  zh: {
    projectHf: (value: string | number | null | undefined) => `项目装的 hyperframes${value}`,
    noNpx: (version: string | number | null | undefined) =>
      `项目指定 hyperframes@${version}，需要 npx 运行，但未找到 npx：请安装 Node.js（含 npm）`,
    npxVersion: (version: string | number | null | undefined) => `npx hyperframes@${version}（项目写的版本）`,
    globalHf: (global: string | number | null | undefined) => `本机装的 hyperframes（${global}）`,
    noHf: '未找到 HyperFrames 命令：项目的 package.json 未指定版本，项目和本机均未安装；可请助手在项目中安装 hyperframes（npm i -D hyperframes@<版本>）',
    notInstalled: (dir: string | number | null | undefined, manager: string | number | null | undefined) =>
      `${dir} 未安装依赖：请在剪辑中打开此项目并安装依赖，或在项目目录运行 ${manager} install`,
    remotionDownload: '渲染用的 Chrome Headless Shell 不在本机时，Remotion 第一次出片会自己下载（要联网）',
    npxDownload:
      '本机没有这个版本时 npx 会先从 npm 下载 hyperframes；渲染用的 Chrome Headless Shell 不在本机时，HyperFrames 会自己下载（都要联网）',
    hfDownload: '渲染用的 Chrome Headless Shell 不在本机时，HyperFrames 第一次出片会自己下载（要联网）',
    projectRemotion: (version: string | number | null | undefined) => `项目自己的 Remotion ${version}`,
    dirEngine: (dir: string | number | null | undefined, engine: string | number | null | undefined) =>
      `${dir}（${engine}）`,
  },
  en: {
    projectHf: (value: string | number | null | undefined) => `hyperframes installed in the project${value}`,
    noNpx: (version: string | number | null | undefined) =>
      `The project pins hyperframes@${version}, which needs npx, but npx wasn't found. Install Node.js (with npm)`,
    npxVersion: (version: string | number | null | undefined) =>
      `npx hyperframes@${version} (version from the project)`,
    globalHf: (global: string | number | null | undefined) => `hyperframes installed on this computer (${global})`,
    noHf: "HyperFrames command not found: the project's package.json doesn't pin a version, and it isn't installed in the project or on this computer. Ask the agent to install hyperframes in the project (npm i -D hyperframes@<version>)",
    notInstalled: (dir: string | number | null | undefined, manager: string | number | null | undefined) =>
      `${dir} has no dependencies installed. Open this project in Editor and install them, or run ${manager} install in the project directory`,
    remotionDownload:
      "If Chrome Headless Shell isn't on this computer, Remotion downloads it on the first render (needs internet)",
    npxDownload:
      "If this version isn't on this computer, npx downloads hyperframes from npm first; if Chrome Headless Shell isn't here, HyperFrames downloads it (both need internet)",
    hfDownload:
      "If Chrome Headless Shell isn't on this computer, HyperFrames downloads it on the first render (needs internet)",
    projectRemotion: (version: string | number | null | undefined) => `The project's own Remotion ${version}`,
    dirEngine: (dir: string | number | null | undefined, engine: string | number | null | undefined) =>
      `${dir} (${engine})`,
  },
})
