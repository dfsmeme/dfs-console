import { bilingual } from '@dfs/contracts'

export const frameTimelineCopy = bilingual({
  zh: {
    spanDuration: (fps: string | number | null | undefined, fps2: string | number | null | undefined) =>
      `${fps}（${fps2}）`,
    caption: '字幕',
    video: '视频',
    audio: '音频',
    image: '图片',
    element: '元素',
    kindLabel: (kind: string | number | null | undefined, label: string | number | null | undefined) =>
      `${kind}：${label}`,
    panel: (owner: string | number | null | undefined) => `分镜：${owner}`,
    composition: (code: string | number | null | undefined) => `合成：${code}`,
    timeline: '时间线',
    noSegments: '代码中没有分段',
    loopOf: (label: string | number | null | undefined) => `循环 ${label}`,
    loop: '循环',
    zoomOutHint: '缩小（Ctrl + 滚轮）',
    zoomOut: '缩小',
    zoomInHint: '放大（Ctrl + 滚轮）',
    zoomIn: '放大',
    fitHint: '缩放至全片',
    fit: '全片',
  },
  en: {
    spanDuration: (fps: string | number | null | undefined, fps2: string | number | null | undefined) =>
      `${fps} (${fps2})`,
    caption: 'Caption',
    video: 'Video',
    audio: 'Audio',
    image: 'Image',
    element: 'Element',
    kindLabel: (kind: string | number | null | undefined, label: string | number | null | undefined) =>
      `${kind}: ${label}`,
    panel: (owner: string | number | null | undefined) => `Panel: ${owner}`,
    composition: (code: string | number | null | undefined) => `Composition: ${code}`,
    timeline: 'Timeline',
    noSegments: 'No segments in the code',
    loopOf: (label: string | number | null | undefined) => `Loop ${label}`,
    loop: 'Loop',
    zoomOutHint: 'Zoom out (Ctrl + wheel)',
    zoomOut: 'Zoom out',
    zoomInHint: 'Zoom in (Ctrl + wheel)',
    zoomIn: 'Zoom in',
    fitHint: 'Fit the whole video',
    fit: 'Fit',
  },
})
