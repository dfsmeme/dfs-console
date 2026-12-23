import { bilingual } from '@dfs/contracts'

interface RemoteNoteTools {
  hyperframes: string
  hyperframesPath: string
  node: string
  chrome: string
  chromePath: string
  ffmpeg: string
}

export const renderEngineCopy = bilingual({
  zh: {
    projectHf: (value: string | number | null | undefined) => `项目装的 hyperframes${value}`,
    noNpx: (version: string | number | null | undefined) =>
      `项目指定 hyperframes@${version}，需要 npx 运行，但未找到 npx：请安装 Node.js（含 npm）`,
    npxVersion: (version: string | number | null | undefined) => `npx hyperframes@${version}（项目写的版本）`,
    globalHf: (global: string | number | null | undefined) => `本机装的 hyperframes（${global}）`,
    cachedHf: (version: string) => `本机 npx 用过的 hyperframes@${version}`,
    thisComputer: '这台电脑',
    remoteNoHf: (machine: string, version: string) =>
      `远程出片不联网，${machine} 上缺少 hyperframes${version ? `@${version}` : ''}：先在 ${machine} 上本地出片一次，或安装 hyperframes${version ? ` ${version}` : ''}`,
    remoteHfVersion: (machine: string, pinned: string, found: string) =>
      `工程锁定 hyperframes@${pinned}，${machine} 上已安装 ${found}。远程出片不联网，版本必须完全一致：先在 ${machine} 上本地出片一次，或安装 hyperframes ${pinned}`,
    remoteNoBrowser: (machine: string, version: string) =>
      `远程出片不联网，${machine} 上缺少 hyperframes 所需的 Chrome${version ? ` ${version}` : ''}：先在 ${machine} 上本地出片一次，或安装 Chrome`,
    browser: (file: string) => `本机浏览器 ${file}`,
    noBrowser: '未找到 Chrome 或 Chromium，安装后重试',
    noFfmpeg: '未找到 ffmpeg 和 ffprobe，安装 FFmpeg 后重试',
    remoteRemotion: 'Remotion 工程不支持远程出片，需在工程所在电脑上本地出片',
    remoteNoFfmpeg: (machine: string) =>
      `远程出片不联网，${machine} 上未找到 FFmpeg（ffmpeg 和 ffprobe）：在 ${machine} 上安装 FFmpeg 后重试`,
    remoteNoNode: (machine: string) => `${machine} 的 PATH 中未找到 Node.js，需在该机器上安装 Node.js 后重试`,
    snapshotFailed: (reason: string) => `工程只读快照创建失败，未出片：${reason}`,
    remoteNotes: (tools: RemoteNoteTools) =>
      `远程会话出的片：从只读快照出，不联网；hyperframes ${tools.hyperframes}（${tools.hyperframesPath}），Node（${tools.node}），Chrome ${tools.chrome ? `${tools.chrome}（${tools.chromePath}）` : `（${tools.chromePath}）`}，FFmpeg（${tools.ffmpeg}）`,
    noHf: '未找到 HyperFrames 命令：项目的 package.json 未指定版本，项目和本机均未安装；可请助手在项目中安装 hyperframes（npm i -D hyperframes@<版本>）',
    notInstalled: (dir: string | number | null | undefined, manager: string | number | null | undefined) =>
      `${dir} 未安装依赖：请在剪辑中打开此项目并安装依赖，或在项目目录运行 ${manager} install`,
    remotionDownload: '渲染用的 Chrome Headless Shell 不在本机时，Remotion 首次出片时会自动下载（需联网）',
    npxDownload:
      '本机没有这个版本时 npx 会先从 npm 下载 hyperframes；渲染用的 Chrome Headless Shell 不在本机时，HyperFrames 会自动下载（均需联网）',
    hfDownload: '渲染用的 Chrome Headless Shell 不在本机时，HyperFrames 首次出片时会自动下载（需联网）',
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
    cachedHf: (version: string) => `hyperframes@${version} already used by npx on this computer`,
    thisComputer: 'this computer',
    remoteNoHf: (machine: string, version: string) =>
      `Remote renders run offline. ${machine} needs hyperframes${version ? `@${version}` : ''}. Render once locally on ${machine} or install hyperframes${version ? ` ${version}` : ''}`,
    remoteHfVersion: (machine: string, pinned: string, found: string) =>
      `The project pins hyperframes@${pinned}, but ${machine} has ${found}. Remote renders run offline and require an exact match. Render once locally on ${machine} or install hyperframes ${pinned}`,
    remoteNoBrowser: (machine: string, version: string) =>
      `Remote renders run offline. HyperFrames requires Chrome${version ? ` ${version}` : ''} on ${machine}. Render once locally there or install Chrome`,
    browser: (file: string) => `browser on this computer: ${file}`,
    noBrowser: 'Chrome or Chromium was not found. Install it and retry',
    noFfmpeg: 'ffmpeg and ffprobe were not found. Install FFmpeg and retry',
    remoteRemotion: 'Remotion projects cannot be rendered remotely. Render locally on the project computer',
    remoteNoFfmpeg: (machine: string) =>
      `Remote renders run offline. FFmpeg (ffmpeg and ffprobe) not found on ${machine}. Install FFmpeg there and retry`,
    remoteNoNode: (machine: string) => `Node.js not found in PATH on ${machine}. Install Node.js there and retry`,
    snapshotFailed: (reason: string) =>
      `Couldn’t create a read-only project snapshot. Rendering did not start: ${reason}`,
    remoteNotes: (tools: RemoteNoteTools) =>
      `Render from a remote session: made from a read-only snapshot, offline; hyperframes ${tools.hyperframes} (${tools.hyperframesPath}), Node (${tools.node}), Chrome ${tools.chrome ? `${tools.chrome} ` : ''}(${tools.chromePath}), FFmpeg (${tools.ffmpeg})`,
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
