import { bilingual } from '@dfs/contracts'
import { REMOTION_ENGINE } from '../edition.ts'

export const engineScaffoldCopy = bilingual({
  zh: {
    hyperframesNotice:
      '截帧、出片、发布照工作台的说明（剪辑的 grab_frames、在剪辑里出片、不发布），这里的预览、截帧、render、publish 命令不用。',
    upgrade: REMOTION_ENGINE
      ? (version: string) => `将 Remotion 换成剪辑使用的 ${version}（remotion upgrade）`
      : () => '',
    noTool: (what: string | number | null | undefined, tool: string | number | null | undefined) =>
      `${what}失败：未安装 ${tool}，请安装 Node.js（含 npm、npx）后重试`,
    timedOut: (what: string | number | null | undefined, _000: string | number | null | undefined) =>
      `${what}失败：超过 ${_000} 分钟未完成，已停止`,
    noNpm: '无法连接 npm，请检查网络后重试',
    commandFailed: '命令失败，输出见详情',
    failed: (what: string | number | null | undefined, reason: string | number | null | undefined) =>
      `${what}失败：${reason}`,
    create: (value: string | number | null | undefined, engine: string | number | null | undefined) =>
      `用 ${value} 创建 ${engine} 项目`,
    noMarker: (
      what: string | number | null | undefined,
      engineDir: string | number | null | undefined,
      marker: string | number | null | undefined,
    ) => `${what}失败：命令已完成，但 ${engineDir}/${marker} 不存在`,
    orientation: (
      engine: string | number | null | undefined,
      width: string | number | null | undefined,
      height: string | number | null | undefined,
    ) => `设置 ${engine} 项目的画幅（${width}×${height}）`,
    noSize: (what: string | number | null | undefined, engineDir: string | number | null | undefined) =>
      `${what}失败：${engineDir}/index.html 里未找到 viewport、html 和 body 的宽高或根合成的 data-width、data-height`,
    noComposition: (what: string | number | null | undefined, engineDir: string | number | null | undefined) =>
      `${what}失败：${engineDir}/src 里要有且只有一个带 width、height 的 <Composition>`,
    installed: (installed: string | number | null | undefined) => `已安装 ${installed}`,
    versionUnreadable: (
      engineDir: string | number | null | undefined,
      remotionMarker: string | number | null | undefined,
    ) => `读取 ${engineDir}/${remotionMarker} 的版本失败`,
    commandDone: (what: string | number | null | undefined, found: string | number | null | undefined) =>
      `${what}失败：命令已完成，${found}`,
    gsap: (version: string | number | null | undefined) => `安装 GSAP（${version}）`,
  },
  en: {
    hyperframesNotice:
      'Follow the console instructions for frame grabs, rendering and publishing (the editor’s grab_frames, render in the editor, no publishing); do not use the preview, snapshot, render or publish commands here.',
    upgrade: REMOTION_ENGINE
      ? (version: string) => `Switch Remotion to the ${version} used by the editor (remotion upgrade)`
      : () => '',
    noTool: (what: string | number | null | undefined, tool: string | number | null | undefined) =>
      `${what} failed: ${tool} is not installed. Install Node.js (with npm and npx) and try again`,
    timedOut: (what: string | number | null | undefined, _000: string | number | null | undefined) =>
      `${what} failed: it didn't finish within ${_000} minutes and was stopped`,
    noNpm: "Can't connect to npm. Check the network and try again",
    commandFailed: 'The command failed. See details for the output',
    failed: (what: string | number | null | undefined, reason: string | number | null | undefined) =>
      `${what} failed: ${reason}`,
    create: (value: string | number | null | undefined, engine: string | number | null | undefined) =>
      `Create a ${engine} project with ${value}`,
    noMarker: (
      what: string | number | null | undefined,
      engineDir: string | number | null | undefined,
      marker: string | number | null | undefined,
    ) => `${what} failed: the command finished, but ${engineDir}/${marker} doesn't exist`,
    orientation: (
      engine: string | number | null | undefined,
      width: string | number | null | undefined,
      height: string | number | null | undefined,
    ) => `Set the ${engine} project's size (${width}×${height})`,
    noSize: (what: string | number | null | undefined, engineDir: string | number | null | undefined) =>
      `${what} failed: ${engineDir}/index.html has no width and height for the viewport, html and body, or data-width and data-height on the root composition`,
    noComposition: (what: string | number | null | undefined, engineDir: string | number | null | undefined) =>
      `${what} failed: ${engineDir}/src needs exactly one <Composition> with width and height`,
    installed: (installed: string | number | null | undefined) => `${installed} installed`,
    versionUnreadable: (
      engineDir: string | number | null | undefined,
      remotionMarker: string | number | null | undefined,
    ) => `Failed to read the version of ${engineDir}/${remotionMarker}`,
    commandDone: (what: string | number | null | undefined, found: string | number | null | undefined) =>
      `${what} failed: the command finished, ${found}`,
    gsap: (version: string | number | null | undefined) => `Install GSAP (${version})`,
  },
})
