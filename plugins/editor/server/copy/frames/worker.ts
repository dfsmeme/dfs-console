import { bilingual } from '@dfs/contracts'

export const frameWorkerCopy = bilingual({
  zh: {
    noBundler:
      '找不到项目自己装的 @remotion/bundler、@remotion/renderer（随 @remotion/cli 一起装）。先在剪辑视图里点"安装依赖"再截帧',
    messageAt: (
      message: string | number | null | undefined,
      file: string | number | null | undefined,
      value: string | number | null | undefined,
    ) => `${message}（${file}${value}）`,
    noBrowser: (error: string | number | null | undefined) => `打不开渲染用的浏览器：${error}`,
    bundleFailed: '项目代码打包失败',
    listTimeout: (value: string | number | null | undefined) => `读合成列表超过 ${value} 秒`,
    listFailed: (error: string | number | null | undefined) => `读合成列表失败：${error}`,
    readTimeout: (id: string | number | null | undefined, value: string | number | null | undefined) =>
      `读合成 ${id} 超过 ${value} 秒`,
    readFailed: (id: string | number | null | undefined, error: string | number | null | undefined) =>
      `读合成 ${id} 失败：${error}`,
    renderTimeout: (seconds: string | number | null | undefined) => `渲染超过 ${seconds} 秒没有完成`,
    noImage: '渲染没有产出图片',
    over: (seconds: string | number | null | undefined) => `超过 ${seconds} 秒`,
    targetError: (target: string | number | null | undefined, error: string | number | null | undefined) =>
      `${target}：${error}`,
    whatFailed: (what: string | number | null | undefined, error: string | number | null | undefined) =>
      `${what}失败：${error}`,
    findShots: '找镜头',
    render: '渲染',
  },
  en: {
    noBundler:
      'Can\'t find the project\'s own @remotion/bundler and @remotion/renderer (installed with @remotion/cli). Click "Install dependencies" in the Editor view, then grab frames',
    messageAt: (
      message: string | number | null | undefined,
      file: string | number | null | undefined,
      value: string | number | null | undefined,
    ) => `${message} (${file}${value})`,
    noBrowser: (error: string | number | null | undefined) => `Can't open the browser for rendering: ${error}`,
    bundleFailed: 'Bundling the project code failed',
    listTimeout: (value: string | number | null | undefined) => `Reading the composition list took more than ${value}s`,
    listFailed: (error: string | number | null | undefined) => `Couldn't read the composition list: ${error}`,
    readTimeout: (id: string | number | null | undefined, value: string | number | null | undefined) =>
      `Reading composition ${id} took more than ${value}s`,
    readFailed: (id: string | number | null | undefined, error: string | number | null | undefined) =>
      `Couldn't read composition ${id}: ${error}`,
    renderTimeout: (seconds: string | number | null | undefined) => `Rendering didn't finish within ${seconds}s`,
    noImage: 'Rendering produced no image',
    over: (seconds: string | number | null | undefined) => `More than ${seconds}s`,
    targetError: (target: string | number | null | undefined, error: string | number | null | undefined) =>
      `${target}: ${error}`,
    whatFailed: (what: string | number | null | undefined, error: string | number | null | undefined) =>
      `${what} failed: ${error}`,
    findShots: 'Finding shots',
    render: 'Rendering',
  },
})
