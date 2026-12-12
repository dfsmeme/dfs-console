import { bilingual } from '@dfs/contracts'

export const shotListCopy = bilingual({
  zh: {
    heads: ['关键帧', '口播', '动效'],
    motions: '动效',
    noKeyframe: '暂无关键帧',
    noVoice: '没有口播',
    noVoiceSeconds: (seconds: string | number | null | undefined) => `没有口播 · ${seconds} 秒`,
    shot: (number: string | number | null | undefined) => `第 ${number} 个镜头`,
    pick: (title: string | number | null | undefined) => `选中${title}`,
    menuOf: (title: string | number | null | undefined) => `${title}的菜单`,
    panel: (number: string | number | null | undefined, name: string | number | null | undefined) =>
      name ? `第 ${number} 条 · ${name}` : `第 ${number} 条`,
    crosses: (list: string | number | null | undefined) => `跨第 ${list} 条`,
    lost: (count: string | number | null | undefined) => `对着的 ${count} 句口播已删除`,
    gap: '对着的口播不再连续',
    order: '对着的口播先后颠倒',
    lineIssue: '口播对不上',
    seam: (from: string | number | null | undefined, to: string | number | null | undefined) =>
      `第 ${from}、${to} 个镜头之间没有接缝动效`,
    motionText: '动效文字',
    span: (from: string | number | null | undefined, to: string | number | null | undefined) =>
      from === to ? `第 ${from} 个` : `第 ${from}–${to} 个`,
    spanLost: '范围对不上',
    goesOn: (to: string | number | null | undefined) => `接上，到第 ${to} 个`,
    openMotion: (id: string | number | null | undefined) => `打开动效 ${id}`,
    effect: (name: string | number | null | undefined) => `参照《${name}》`,
  },
  en: {
    heads: ['Keyframe', 'Voiceover', 'Motions'],
    motions: 'Motions',
    noKeyframe: 'No keyframe yet',
    noVoice: 'No voiceover',
    noVoiceSeconds: (seconds: string | number | null | undefined) => `No voiceover · ${seconds} s`,
    shot: (number: string | number | null | undefined) => `Shot ${number}`,
    pick: (title: string | number | null | undefined) => `Select ${title}`,
    menuOf: (title: string | number | null | undefined) => `${title} menu`,
    panel: (number: string | number | null | undefined, name: string | number | null | undefined) =>
      name ? `Panel ${number} · ${name}` : `Panel ${number}`,
    crosses: (list: string | number | null | undefined) => `Spans panels ${list}`,
    lost: (count: string | number | null | undefined) => `${count} of its lines were deleted`,
    gap: 'Its lines are no longer consecutive',
    order: 'Its lines are out of order',
    lineIssue: "Lines don't match",
    seam: (from: string | number | null | undefined, to: string | number | null | undefined) =>
      `No seam motion between shots ${from} and ${to}`,
    motionText: 'Motion text',
    span: (from: string | number | null | undefined, to: string | number | null | undefined) =>
      from === to ? `shot ${from}` : `shots ${from}–${to}`,
    spanLost: "Range doesn't fit",
    goesOn: (to: string | number | null | undefined) => `Continues to shot ${to}`,
    openMotion: (id: string | number | null | undefined) => `Open motion ${id}`,
    effect: (name: string | number | null | undefined) => `Reference "${name}"`,
  },
})
