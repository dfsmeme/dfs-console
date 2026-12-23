import { bilingual } from '@dfs/contracts'

export const jianyingCopy = bilingual({
  zh: {
    noLayers: '还没有图层。剪映工程照图层导出，先铺初剪或添加图层',
    changed: '导出时图层被改了，请再导出一次',
    busy: (name: string) => `正在导出“${name}”`,
    noFolder: '工作台所在的电脑上没有找到剪映的草稿目录，请改成下载压缩包',
    badRoot:
      '请填写草稿目录的完整路径，例如 C:\\Users\\名字\\AppData\\Local\\JianyingPro\\User Data\\Projects\\com.lveditor.draft',
    badRequest: '请求格式不对',
    taken: (name: string) => `草稿目录里已经有“${name}”，没有覆盖`,
    gone: '导出的工程已经清掉了，请重新导出',
    closed: '剪辑重启，导出停下了，请重新导出',
    fileGone: (layer: string) => `图层“${layer}”的文件找不到`,
    unreadable: (layer: string) => `图层“${layer}”的文件读不出时长或大小`,
    convertFailed: (layer: string, reason: string) => `图层“${layer}”转不成剪映能用的格式：${reason}`,
    video: '画面',
    audio: '声音',
    text: '文字',
    base: '底图',
    motionWhole: (names: string) => `动效在剪映里是带透明底的视频，只能整段调整：${names}`,
    baseWhole: '工程自己画的底图是一整段视频',
    pictureWhole: (names: string) => `这些图片转成了整幅透明图，只能整张调整：${names}`,
    shorter: (name: string, seconds: number) => `“${name}”的素材短 ${seconds} 秒，剪映里到素材结尾为止`,
    ended: (name: string) => `“${name}”选的位置超出了素材长度，没有带过去`,
    font: '文字用剪映的默认字体，大小按画面换算，打开后请核对换行和字号',
  },
  en: {
    noLayers: 'No layers yet. Jianying projects are exported from layers, so lay a rough cut or add layers first',
    changed: 'The layers changed during the export. Export again',
    busy: (name: string) => `Already exporting "${name}"`,
    noFolder: 'No Jianying drafts folder found on the computer running the console. Download the zip instead',
    badRoot:
      'Enter the full path of the drafts folder, such as C:\\Users\\me\\AppData\\Local\\JianyingPro\\User Data\\Projects\\com.lveditor.draft',
    badRequest: 'Malformed request',
    taken: (name: string) => `The drafts folder already has "${name}". Nothing was overwritten`,
    gone: 'The exported project was cleared. Export again',
    closed: 'The editor restarted and the export stopped. Export again',
    fileGone: (layer: string) => `The file of layer "${layer}" wasn't found`,
    unreadable: (layer: string) => `Couldn't read the length or size of layer "${layer}"`,
    convertFailed: (layer: string, reason: string) =>
      `Couldn't convert layer "${layer}" to a format Jianying reads: ${reason}`,
    video: 'Picture',
    audio: 'Sound',
    text: 'Text',
    base: 'Background',
    motionWhole: (names: string) =>
      `Motion becomes video with a transparent background, adjustable only as a whole: ${names}`,
    baseWhole: "The project's own picture is one video",
    pictureWhole: (names: string) => `These images became full-frame transparent images: ${names}`,
    shorter: (name: string, seconds: number) =>
      `"${name}" is ${seconds} s longer than its file, so it ends with the file in Jianying`,
    ended: (name: string) => `"${name}" starts past the end of its file and was left out`,
    font: "Text uses Jianying's default font with sizes converted from the frame. Check line breaks and sizes after opening",
  },
})
