import { bilingual } from '@dfs/contracts'

export const panelsCopy = bilingual({
  zh: {
    notInBoard: '不在分镜中',
    crosses: (numbers: string | number | null | undefined) => `跨 ${numbers}`,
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
    ) => `${number}（分镜 ID ${id}）${id2}`,
    visual: (visual: string | number | null | undefined) => `画面：${visual}`,
    noId: (code: string | number | null | undefined) => `分镜表和镜头表中没有 ID 为 ${code} 的分镜或镜头`,
    shots: (value: string | number | null | undefined) => `镜头：${value}`,
    panels: '分镜',
    shotsLayer: '镜头',
    titleId: (span: string | number | null | undefined, id: string | number | null | undefined) => `${span}（${id}）`,
    range: (
      first: string | number | null | undefined,
      last: string | number | null | undefined,
      spansCount: string | number | null | undefined,
    ) => `${first} 至 ${last}（${spansCount} 段）`,
    shotWhere: (
      shot: string | number | null | undefined,
      id: string | number | null | undefined,
      panel: string | number | null | undefined,
    ) => `${shot}（镜头 ID ${id}，${panel}）`,
    panelWhere: (panel: string | number | null | undefined, id: string | number | null | undefined) =>
      `${panel}（分镜 ID ${id}，代码中未分镜头）`,
    codeSegment: (code: string | number | null | undefined, NOT_IN_STORYBOARD: string | number | null | undefined) =>
      `代码中的段 ${code}（${NOT_IN_STORYBOARD}）`,
  },
  en: {
    notInBoard: 'Not in the storyboard',
    crosses: (numbers: string | number | null | undefined) => `spans ${numbers}`,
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
    ) => `${number} (panel ID ${id})${id2}`,
    visual: (visual: string | number | null | undefined) => `Visual: ${visual}`,
    noId: (code: string | number | null | undefined) =>
      `No panel or shot with ID ${code} in the storyboard or shot list`,
    shots: (value: string | number | null | undefined) => `Shots: ${value}`,
    panels: 'Panels',
    shotsLayer: 'Shots',
    titleId: (span: string | number | null | undefined, id: string | number | null | undefined) => `${span} (${id})`,
    range: (
      first: string | number | null | undefined,
      last: string | number | null | undefined,
      spansCount: string | number | null | undefined,
    ) => `${first} to ${last} (${spansCount} segments)`,
    shotWhere: (
      shot: string | number | null | undefined,
      id: string | number | null | undefined,
      panel: string | number | null | undefined,
    ) => `${shot} (shot ID ${id}, ${panel})`,
    panelWhere: (panel: string | number | null | undefined, id: string | number | null | undefined) =>
      `${panel} (panel ID ${id}, no shots in the code)`,
    codeSegment: (code: string | number | null | undefined, NOT_IN_STORYBOARD: string | number | null | undefined) =>
      `Code segment ${code} (${NOT_IN_STORYBOARD})`,
  },
})
