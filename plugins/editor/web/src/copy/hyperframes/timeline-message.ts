import { bilingual } from '@dfs/contracts'

export const timelineMessageCopy = bilingual({
  zh: {
    caption: '字幕',
    video: '视频',
    image: '图片',
    element: '元素',
    sound: '声音',
    file: (file: string | number | null | undefined) => `文件：${file}`,
    id: (id: string | number | null | undefined) => `ID：${id}`,
    code: (fileName: string | number | null | undefined, lineNumber: string | number | null | undefined) =>
      `代码：${fileName}:${lineNumber}`,
    muted: '静音',
    label: (label: string | number | null | undefined) => `标签：${label}`,
    more: (count: string | number | null | undefined) => `另有 ${count} 个小元素`,
  },
  en: {
    caption: 'Caption',
    video: 'Video',
    image: 'Image',
    element: 'Element',
    sound: 'Sound',
    file: (file: string | number | null | undefined) => `File: ${file}`,
    id: (id: string | number | null | undefined) => `ID: ${id}`,
    code: (fileName: string | number | null | undefined, lineNumber: string | number | null | undefined) =>
      `Code: ${fileName}:${lineNumber}`,
    muted: 'Muted',
    label: (label: string | number | null | undefined) => `Label: ${label}`,
    more: (count: string | number | null | undefined) => `${count} more small elements`,
  },
})
