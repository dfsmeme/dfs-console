import { bilingual } from '@dfs/contracts'

export const jianyingText = bilingual({
  zh: {
    exportJianying:
      '把网页工程的图层导出成剪映能接着改的工程，和出片分开。负责人要剪映工程时用。视频、图片、声音、文字是分开的片段，动效是带透明底的视频。会等到做完或等够 50 秒，没做完再用 status 看。不改工程，不上传。',
    action: 'start 开始，status 看进度和结果，cancel 停下。默认 start',
    draftRoot:
      '剪映装在别的电脑时，写那台电脑的草稿目录完整路径，做成压缩包由负责人在剪辑页下载。不写时直接放进工作台这台电脑的剪映。不知道路径就问负责人',
    running: (name: string, step: string, percent: number) => `正在导出“${name}”：${step}，${percent}%`,
    none: '还没有导出过，或上次的已经清掉',
    folder: (name: string, root: string) =>
      `已把“${name}”放进剪映的草稿目录 ${root}。打开剪映就能看到，已经开着的要重新打开`,
    zip: (name: string, root: string) =>
      `“${name}”的压缩包做好了。请负责人在剪辑顶上点“导出剪映工程”下载，解开后把整个文件夹放进 ${root}`,
    failed: (reason: string) => `导出没做成：${reason}`,
    canceled: '导出已停下，没有留下文件',
    notes: '要告诉负责人：',
    badArguments: (reason: string) => `参数不对：${reason}`,
    steps: { prepare: '准备', files: '拷素材', motion: '转动效', page: '转底图', save: '写工程' },
  },
  en: {
    exportJianying:
      'Export the layers of the web project as a Jianying project that can still be edited, separate from rendering. Use it when the user wants a Jianying project. Videos, images, sounds and text stay separate clips, and motion becomes video with a transparent background. Waits until done or 50 seconds; use status if it is still running. Does not change the project or upload anything.',
    action: 'start, status for progress and result, or cancel. start by default',
    draftRoot:
      "When Jianying is on another computer, the full path of that computer's drafts folder; the result is a zip the user downloads on the editor page. Leave it out to put the project straight into Jianying on the computer running the console. Ask the user if you don't know the path",
    running: (name: string, step: string, percent: number) => `Exporting "${name}": ${step}, ${percent}%`,
    none: 'Nothing exported yet, or the last one was cleared',
    folder: (name: string, root: string) =>
      `Put "${name}" in Jianying's drafts folder ${root}. It shows up when Jianying opens; restart Jianying if it is already open`,
    zip: (name: string, root: string) =>
      `The zip of "${name}" is ready. Ask the user to click "Export to Jianying" at the top of the editor to download it, then unzip it and put the whole folder in ${root}`,
    failed: (reason: string) => `The export failed: ${reason}`,
    canceled: 'The export was stopped and left no files',
    notes: 'Tell the user:',
    badArguments: (reason: string) => `Bad arguments: ${reason}`,
    steps: {
      prepare: 'preparing',
      files: 'copying assets',
      motion: 'converting motion',
      page: 'converting the background',
      save: 'writing the project',
    },
  },
})
