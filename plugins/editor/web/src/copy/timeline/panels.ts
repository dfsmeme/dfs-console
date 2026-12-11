import { bilingual } from '@dfs/contracts'

export const panelsCopy = bilingual({
  zh: {
    notInBoard: '不在分镜中',
    shotOfPanel: (panel: string | number | null | undefined, shot: string | number | null | undefined) =>
      `第 ${panel} 条的第 ${shot} 个镜头`,
    shot: (number: string | number | null | undefined) => `镜头 ${number}`,
    panelName: (number: string | number | null | undefined, value: string | number | null | undefined) =>
      `第 ${number} 条${value}`,
    panel: (number: string | number | null | undefined) => `第 ${number} 条`,
    codeNotIn: (code: string | number | null | undefined, NOT_IN_STORYBOARD: string | number | null | undefined) =>
      `${code}（${NOT_IN_STORYBOARD}）`,
    codeNote: (code: string | number | null | undefined) => ` · 代码中为 ${code}`,
    shotDetail: (
      number: string | number | null | undefined,
      id: string | number | null | undefined,
      id2: string | number | null | undefined,
    ) => `${number}（镜头 ID ${id}）${id2}`,
    voice: (voiceover: string | number | null | undefined) => `口播：${voiceover}`,
    panelDetail: (
      number: string | number | null | undefined,
      id: string | number | null | undefined,
      id2: string | number | null | undefined,
    ) => `第 ${number} 条分镜（分镜 ID ${id}）${id2}`,
    visual: (visual: string | number | null | undefined) => `画面：${visual}`,
    noId: (code: string | number | null | undefined) => `分镜表中没有 ID 为 ${code} 的粗分镜或镜头`,
    panelId: (number: string | number | null | undefined, id: string | number | null | undefined) =>
      `第 ${number} 条分镜（分镜 ID ${id}）`,
    shots: (value: string | number | null | undefined) => `镜头：${value}`,
    storyboard: '分镜',
    panels: '粗分镜',
    shotsLayer: '镜头',
    titleId: (span: string | number | null | undefined, id: string | number | null | undefined) => `${span}（${id}）`,
    range: (
      first: string | number | null | undefined,
      last: string | number | null | undefined,
      spansCount: string | number | null | undefined,
    ) => `${first} 至 ${last}（${spansCount} 段）`,
    shotWhere: (
      number: string | number | null | undefined,
      number2: string | number | null | undefined,
      id: string | number | null | undefined,
      panel: string | number | null | undefined,
    ) => `${number} ${number2}（镜头 ID ${id}，${panel}）`,
    panelWhere: (panel: string | number | null | undefined, id: string | number | null | undefined) =>
      `${panel}（分镜 ID ${id}，代码中未分镜头）`,
    codeSegment: (code: string | number | null | undefined, NOT_IN_STORYBOARD: string | number | null | undefined) =>
      `代码中的段 ${code}（${NOT_IN_STORYBOARD}）`,
    where: (where: string | number | null | undefined) => `所在：${where}`,
    time: (time: string | number | null | undefined) => `时间：${time}`,
  },
  en: {
    notInBoard: 'Not in the storyboard',
    shotOfPanel: (panel: string | number | null | undefined, shot: string | number | null | undefined) =>
      `Shot ${shot} of panel ${panel}`,
    shot: (number: string | number | null | undefined) => `Shot ${number}`,
    panelName: (number: string | number | null | undefined, value: string | number | null | undefined) =>
      `Panel ${number}${value}`,
    panel: (number: string | number | null | undefined) => `Panel ${number}`,
    codeNotIn: (code: string | number | null | undefined, NOT_IN_STORYBOARD: string | number | null | undefined) =>
      `${code} (${NOT_IN_STORYBOARD})`,
    codeNote: (code: string | number | null | undefined) => ` · ${code} in the code`,
    shotDetail: (
      number: string | number | null | undefined,
      id: string | number | null | undefined,
      id2: string | number | null | undefined,
    ) => `${number} (shot ID ${id})${id2}`,
    voice: (voiceover: string | number | null | undefined) => `Voiceover: ${voiceover}`,
    panelDetail: (
      number: string | number | null | undefined,
      id: string | number | null | undefined,
      id2: string | number | null | undefined,
    ) => `Panel ${number} (panel ID ${id})${id2}`,
    visual: (visual: string | number | null | undefined) => `Visual: ${visual}`,
    noId: (code: string | number | null | undefined) => `No panel or shot with ID ${code} in the storyboard`,
    panelId: (number: string | number | null | undefined, id: string | number | null | undefined) =>
      `Panel ${number} (panel ID ${id})`,
    shots: (value: string | number | null | undefined) => `Shots: ${value}`,
    storyboard: 'Storyboard',
    panels: 'Panels',
    shotsLayer: 'Shots',
    titleId: (span: string | number | null | undefined, id: string | number | null | undefined) => `${span} (${id})`,
    range: (
      first: string | number | null | undefined,
      last: string | number | null | undefined,
      spansCount: string | number | null | undefined,
    ) => `${first} to ${last} (${spansCount} segments)`,
    shotWhere: (
      number: string | number | null | undefined,
      number2: string | number | null | undefined,
      id: string | number | null | undefined,
      panel: string | number | null | undefined,
    ) => `${number} ${number2} (shot ID ${id}, ${panel})`,
    panelWhere: (panel: string | number | null | undefined, id: string | number | null | undefined) =>
      `${panel} (panel ID ${id}, no shots in the code)`,
    codeSegment: (code: string | number | null | undefined, NOT_IN_STORYBOARD: string | number | null | undefined) =>
      `Code segment ${code} (${NOT_IN_STORYBOARD})`,
    where: (where: string | number | null | undefined) => `Where: ${where}`,
    time: (time: string | number | null | undefined) => `Time: ${time}`,
  },
})
