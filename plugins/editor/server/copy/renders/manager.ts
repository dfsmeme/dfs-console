import { bilingual } from '@dfs/contracts'

export const renderManagerCopy = bilingual({
  zh: {
    notYours: '正在出的这一片不是从这台远程工作台的会话出的，这里不能停；请在项目所在的那台电脑本机停',
    busy: '正在出片，完成或停止后可开始',
    noJob: '当前没有出片任务',
    recordsUnreadable: (file: string | number | null | undefined, aside: string | number | null | undefined) =>
      `剪辑：出片记录 ${file} 读不出来，改名留在 ${aside}，从空的开始`,
    busyNow: (BUSY: string | number | null | undefined, running: string | number | null | undefined) =>
      `${BUSY}（当前：${running}）`,
    hfSizeFailed: (HYPERFRAMES_ENTRY: string | number | null | undefined) =>
      `${HYPERFRAMES_ENTRY} 根合成的宽高（data-width、data-height）读取失败，无法修改分辨率：请使用原样`,
    noProject: (value: string | number | null | undefined) => `${value}：在剪辑里指定项目目录后再出片`,
    wrongProject: (
      dir: string | number | null | undefined,
      engine: string | number | null | undefined,
      dir2: string | number | null | undefined,
      engine2: string | number | null | undefined,
    ) => `项目目录是 ${dir}（${engine}），不是 ${dir2}（${engine2}）`,
    pickComposition: '请选择合成',
    exists: (out: string | number | null | undefined) => `${out} 已存在，请更换成片名`,
    project: '项目',
    temp: '临时文件',
    lowDisk: (where: string | number | null | undefined, free: string | number | null | undefined) =>
      `${where}所在磁盘仅剩 ${free}，请先清理空间`,
    renderLine: (
      project: string | number | null | undefined,
      composition: string | number | null | undefined,
      out: string | number | null | undefined,
    ) => `出片：${project} · ${composition} → ${out}`,
    settingsLine: (settings: string | number | null | undefined) => `出片要求：${settings}`,
    using: (runner: string | number | null | undefined) => `用 ${runner}`,
    startFailed: (message: string | number | null | undefined, name: string | number | null | undefined) =>
      `出片进程启动失败：${message}（${name}）`,
    diskFull: (free: string | number | null | undefined, reason: string | number | null | undefined) =>
      `磁盘空间不足（仅剩 ${free}），请清理后重试；${reason}`,
    noAssets: '无法连接素材库，成片仅保存在工程中',
    notSaved: (message: string | number | null | undefined) => `剪辑：成片没存进素材库：${message}`,
    noRecord: '出片记录中没有此成片',
    assetsNeedConsole: '无法连接素材库：请在工作台中打开剪辑后重试',
    notDone: '出片未完成，没有可存入的成片',
    gone: (out: string | number | null | undefined) => `工程中的 ${out} 已不存在`,
    cantConnect: (message: string | number | null | undefined) => `无法连接素材库：${message}`,
    sizeUnsupported: (width: number, height: number, wanted: string, offered: string) =>
      `此项目尺寸（${width}×${height}）不支持 ${wanted}${offered ? `：可选原样、${offered}` : '：仅支持原样'}`,
  },
  en: {
    notYours:
      "The render in progress wasn't started from a session on this remote console, so it can't be stopped from here; stop it on the computer that holds the project",
    busy: 'A render is running. Start after it finishes or stops',
    noJob: 'No render job right now',
    recordsUnreadable: (file: string | number | null | undefined, aside: string | number | null | undefined) =>
      `Editor: render records ${file} couldn't be read. Renamed to ${aside}, starting empty`,
    busyNow: (BUSY: string | number | null | undefined, running: string | number | null | undefined) =>
      `${BUSY} (current: ${running})`,
    hfSizeFailed: (HYPERFRAMES_ENTRY: string | number | null | undefined) =>
      `Couldn't read the width and height (data-width, data-height) of the ${HYPERFRAMES_ENTRY} root composition, so the resolution can't change. Use the original`,
    noProject: (value: string | number | null | undefined) =>
      `${value}: set the project directory in Editor before rendering`,
    wrongProject: (
      dir: string | number | null | undefined,
      engine: string | number | null | undefined,
      dir2: string | number | null | undefined,
      engine2: string | number | null | undefined,
    ) => `The video project directory is ${dir} (${engine}), not ${dir2} (${engine2})`,
    pickComposition: 'Choose a composition',
    exists: (out: string | number | null | undefined) => `${out} already exists. Choose another output name`,
    project: 'The project',
    temp: 'Temporary files',
    lowDisk: (where: string | number | null | undefined, free: string | number | null | undefined) =>
      `The disk for ${where} has only ${free} left. Free up space first`,
    renderLine: (
      project: string | number | null | undefined,
      composition: string | number | null | undefined,
      out: string | number | null | undefined,
    ) => `Render: ${project} · ${composition} → ${out}`,
    settingsLine: (settings: string | number | null | undefined) => `Render settings: ${settings}`,
    using: (runner: string | number | null | undefined) => `Using ${runner}`,
    startFailed: (message: string | number | null | undefined, name: string | number | null | undefined) =>
      `The render process failed to start: ${message} (${name})`,
    diskFull: (free: string | number | null | undefined, reason: string | number | null | undefined) =>
      `Not enough disk space (${free} left). Free up space and retry; ${reason}`,
    noAssets: "Can't connect to the asset library. The video is saved only in the project",
    notSaved: (message: string | number | null | undefined) =>
      `Editor: the video wasn't saved to the asset library: ${message}`,
    noRecord: "This video isn't in the render records",
    assetsNeedConsole: "Can't connect to the asset library: open Editor in the console and retry",
    notDone: "The render isn't finished. Nothing to save",
    gone: (out: string | number | null | undefined) => `${out} no longer exists in the project`,
    cantConnect: (message: string | number | null | undefined) => `Can't connect to the asset library: ${message}`,
    sizeUnsupported: (width: number, height: number, wanted: string, offered: string) =>
      `This project's size (${width}×${height}) doesn't support ${wanted}${offered ? `. Options: original, ${offered}` : '. Only the original is supported'}`,
  },
})
