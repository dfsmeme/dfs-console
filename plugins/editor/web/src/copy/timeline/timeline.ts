import { bilingual } from '@dfs/contracts'

export const timelineCopy = bilingual({
  zh: {
    spanDuration: (fps: string | number | null | undefined, fps2: string | number | null | undefined) =>
      `${fps}（${fps2}）`,
    panel: (text: string | number | null | undefined) => `分镜：${text}`,
    loops: (loops: string | number | null | undefined) => ` · 循环 ${loops} 次`,
    code: (location: string | number | null | undefined) => `代码：${location}`,
    originalAudio: '视频原声',
    muted: '静音',
    listed: (listed: string | number | null | undefined, namesCount: string | number | null | undefined) =>
      `${listed} …共 ${namesCount} 张`,
    scanning: '正在扫描视频和音频…',
    noSequence: '此合成中没有 Sequence 或媒体',
    noMedia: '此合成中没有视频和音频',
    expandAll: '展开全部轨道',
    collapseOthers: '收起其他轨道',
    timeline: '时间线',
    zoomOutHint: '缩小（Ctrl + 滚轮）',
    zoomOut: '缩小',
    zoomInHint: '放大（Ctrl + 滚轮）',
    zoomIn: '放大',
    fitHint: '缩放至全片',
    fit: '全片',
    scanProgress: '扫描进度',
    clips: (count: string | number | null | undefined) => `${count} 个片段`,
    videoSound: (label: string | number | null | undefined) => `${label}（视频声音）`,
    itemLabel: (kind: string, label: string) =>
      `${kind === 'video' ? '视频' : kind === 'image' ? '图片' : '音频'}：${label}`,
  },
  en: {
    spanDuration: (fps: string | number | null | undefined, fps2: string | number | null | undefined) =>
      `${fps} (${fps2})`,
    panel: (text: string | number | null | undefined) => `Storyboard: ${text}`,
    loops: (loops: string | number | null | undefined) => ` · loops ${loops} times`,
    code: (location: string | number | null | undefined) => `Code: ${location}`,
    originalAudio: 'Original video audio',
    muted: 'Muted',
    listed: (listed: string | number | null | undefined, namesCount: string | number | null | undefined) =>
      `${listed} …${namesCount} in total`,
    scanning: 'Scanning video and audio…',
    noSequence: 'No Sequence or media in this composition',
    noMedia: 'No video or audio in this composition',
    expandAll: 'Expand all tracks',
    collapseOthers: 'Collapse other tracks',
    timeline: 'Timeline',
    zoomOutHint: 'Zoom out (Ctrl + wheel)',
    zoomOut: 'Zoom out',
    zoomInHint: 'Zoom in (Ctrl + wheel)',
    zoomIn: 'Zoom in',
    fitHint: 'Fit the whole video',
    fit: 'Fit',
    scanProgress: 'Scan progress',
    clips: (count: string | number | null | undefined) => `${count} clips`,
    videoSound: (label: string | number | null | undefined) => `${label} (video sound)`,
    itemLabel: (kind: string, label: string) =>
      `${kind === 'video' ? 'Video' : kind === 'image' ? 'Image' : 'Audio'}: ${label}`,
  },
})
