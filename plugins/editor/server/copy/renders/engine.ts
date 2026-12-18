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
      `远程出片不联网，${machine} 上没有现成的 hyperframes${version ? `@${version}` : ''}：在 ${machine} 本机先出一次片，或装好 hyperframes${version ? ` ${version}` : ''}`,
    remoteHfVersion: (machine: string, pinned: string, found: string) =>
      `工程锁定 hyperframes@${pinned}，${machine} 上装的是 ${found}；远程出片只用完全一致的那份、不联网：在 ${machine} 本机先出一次片，或装好 hyperframes ${pinned}`,
    remoteNoBrowser: (machine: string, version: string) =>
      `远程出片不联网，${machine} 上没有 hyperframes 要的 Chrome${version ? ` ${version}` : ''}：在 ${machine} 本机先出一次片，或装好 Chrome`,
    remoteRemotion: '远程出片暂时只支持 HyperFrames 工程，Remotion 工程请在那台电脑本机出',
    remoteNoFfmpeg: (machine: string) =>
      `远程出片不联网，${machine} 上没找到 FFmpeg（ffmpeg 和 ffprobe）：在 ${machine} 本机装好 FFmpeg 再出`,
    remoteNoNode: (machine: string) => `${machine} 的 PATH 里没有 Node.js：在 ${machine} 本机装好 Node.js 再出`,
    snapshotFailed: (reason: string) => `出片前没能把工程做成只读快照，没有出片：${reason}`,
    remoteNotes: (tools: RemoteNoteTools) =>
      `远程会话出的片：从只读快照出，不联网；hyperframes ${tools.hyperframes}（${tools.hyperframesPath}），Node（${tools.node}），Chrome ${tools.chrome ? `${tools.chrome}（${tools.chromePath}）` : `（${tools.chromePath}）`}，FFmpeg（${tools.ffmpeg}）`,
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
    cachedHf: (version: string) => `hyperframes@${version} already used by npx on this computer`,
    thisComputer: 'this computer',
    remoteNoHf: (machine: string, version: string) =>
      `Remote renders stay offline, and ${machine} has no hyperframes${version ? `@${version}` : ''} ready: render once on ${machine} itself, or install hyperframes${version ? ` ${version}` : ''}`,
    remoteHfVersion: (machine: string, pinned: string, found: string) =>
      `The project pins hyperframes@${pinned}, but ${machine} has ${found}. Remote renders only use the exact same version and stay offline: render once on ${machine} itself, or install hyperframes ${pinned}`,
    remoteNoBrowser: (machine: string, version: string) =>
      `Remote renders stay offline, and ${machine} doesn't have the Chrome${version ? ` ${version}` : ''} hyperframes needs: render once on ${machine} itself, or install Chrome`,
    remoteRemotion:
      'Remote renders only support HyperFrames projects for now; render Remotion projects on that computer itself',
    remoteNoFfmpeg: (machine: string) =>
      `Remote renders stay offline, and FFmpeg (ffmpeg and ffprobe) wasn't found on ${machine}: install FFmpeg on ${machine} first`,
    remoteNoNode: (machine: string) => `Node.js isn't on the PATH of ${machine}: install Node.js on ${machine} first`,
    snapshotFailed: (reason: string) =>
      `Couldn't make a read-only snapshot of the project before rendering, so nothing was rendered: ${reason}`,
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
