import { bilingual } from '@dfs/contracts'

export const renderRunnerCopy = bilingual({
  zh: {
    notInstalled: '工程未安装 @remotion/bundler、@remotion/renderer：请先安装工程依赖',
    noEntry: '出片任务缺少 Remotion 工程入口',
    remotionVersion: (version: string | number | null | undefined) =>
      `Remotion ${version}（工程自己装的 @remotion/renderer）`,
    bundling: '打包工程代码…',
    bundleFailed: '工程代码打包失败，详见日志',
    compositionFailed: (composition: string | number | null | undefined) =>
      `合成 ${composition} 读取失败：工程中没有此合成或代码出错，详见日志`,
    oddSize: (
      width: string | number | null | undefined,
      height: string | number | null | undefined,
      resolution: string | number | null | undefined,
    ) => `合成 ${width}×${height} 缩放到短边 ${resolution} 后宽高不是偶数，H.264 不支持：请更换分辨率`,
    compositionInfo: (
      id: string | number | null | undefined,
      width: string | number | null | undefined,
      height: string | number | null | undefined,
      fps: string | number | null | undefined,
      durationInFrames: string | number | null | undefined,
      width2: string | number | null | undefined,
      height2: string | number | null | undefined,
    ) => `合成 ${id}：${width}×${height}，${fps} fps，${durationInFrames} 帧；出 ${width2}×${height2}`,
    renderFailed: 'Remotion 渲染出错，详见日志',
    noHfCommand: '出片任务缺少 HyperFrames 命令',
    noCommand: (command: string | number | null | undefined) =>
      `未找到命令 ${command}：请安装 Node.js（含 npm、npx）或在工程中安装 hyperframes`,
    hfStartFailed: (message: string | number | null | undefined) => `HyperFrames 启动失败：${message}`,
    hfExit: (code: string | number | null | undefined) => `HyperFrames 异常退出（退出码 ${code}），详见日志`,
    silent: '成片没有声音，不统一响度',
    normalizing: (target: string | number | null | undefined) =>
      `统一响度到 ${target} LUFS（ffmpeg loudnorm 两遍）：先量…`,
    ffmpegFailed: (message: string | number | null | undefined) => `ffmpeg 启动失败：${message}`,
    measureFailed: '成片响度测量失败，详见日志',
    measured: (
      input_i: string | number | null | undefined,
      input_tp: string | number | null | undefined,
      input_lra: string | number | null | undefined,
    ) => `量到 ${input_i} LUFS，真峰值 ${input_tp} dBTP，响度范围 ${input_lra} LU`,
    mute: '声音是静音，不统一响度',
    normalizeFailed: '统一响度失败，详见日志',
    normalized: '响度统一好了',
    exists: (out: string | number | null | undefined) => `${out} 已存在，请更换成片名`,
    failed: (error: string | number | null | undefined) => `出片出错：${error}`,
  },
  en: {
    notInstalled:
      "The project doesn't have @remotion/bundler and @remotion/renderer installed. Install the project's dependencies first",
    noEntry: 'The render job has no Remotion entry',
    remotionVersion: (version: string | number | null | undefined) =>
      `Remotion ${version} (the project's own @remotion/renderer)`,
    bundling: 'Bundling project code…',
    bundleFailed: 'Bundling the project code failed. See the log',
    compositionFailed: (composition: string | number | null | undefined) =>
      `Couldn't read composition ${composition}: it isn't in the project or the code has an error. See the log`,
    oddSize: (
      width: string | number | null | undefined,
      height: string | number | null | undefined,
      resolution: string | number | null | undefined,
    ) =>
      `Composition ${width}×${height} scaled to short side ${resolution} isn't an even size, which H.264 doesn't support. Choose another resolution`,
    compositionInfo: (
      id: string | number | null | undefined,
      width: string | number | null | undefined,
      height: string | number | null | undefined,
      fps: string | number | null | undefined,
      durationInFrames: string | number | null | undefined,
      width2: string | number | null | undefined,
      height2: string | number | null | undefined,
    ) => `Composition ${id}: ${width}×${height}, ${fps} fps, ${durationInFrames} frames; output ${width2}×${height2}`,
    renderFailed: 'Remotion rendering failed. See the log',
    noHfCommand: 'The render job has no HyperFrames command',
    noCommand: (command: string | number | null | undefined) =>
      `Command ${command} not found. Install Node.js (with npm and npx) or install hyperframes in the project`,
    hfStartFailed: (message: string | number | null | undefined) => `HyperFrames failed to start: ${message}`,
    hfExit: (code: string | number | null | undefined) =>
      `HyperFrames exited abnormally (exit code ${code}). See the log`,
    silent: "The video has no audio, so loudness isn't normalized",
    normalizing: (target: string | number | null | undefined) =>
      `Normalizing loudness to ${target} LUFS (ffmpeg loudnorm, two passes): measuring first…`,
    ffmpegFailed: (message: string | number | null | undefined) => `ffmpeg failed to start: ${message}`,
    measureFailed: 'Measuring loudness failed. See the log',
    measured: (
      input_i: string | number | null | undefined,
      input_tp: string | number | null | undefined,
      input_lra: string | number | null | undefined,
    ) => `Measured ${input_i} LUFS, true peak ${input_tp} dBTP, loudness range ${input_lra} LU`,
    mute: "The audio is silent, so loudness isn't normalized",
    normalizeFailed: 'Loudness normalization failed. See the log',
    normalized: 'Loudness normalized',
    exists: (out: string | number | null | undefined) => `${out} already exists. Choose another output name`,
    failed: (error: string | number | null | undefined) => `Render error: ${error}`,
  },
})
