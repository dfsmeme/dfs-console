import { bilingual } from '@dfs/contracts'

export const focusAgentText = bilingual({
  zh: {
    range: '负责人在剪辑时间线上选了一段时间：',
    shot: '负责人引用了剪辑时间线上的一个镜头：',
    panel: '负责人引用了剪辑时间线上的一个分镜：',
    segment: '负责人引用了剪辑时间线上的一段：',
    motion: '负责人引用了剪辑时间线上的一条动效：',
    moment: '负责人引用了样片停在的这一刻：',
    composition: (id: string) => `- 合成：${id}`,
    span: (from: string, to: string, first: number, last: number, length: string) =>
      `- 在片子里：${from} – ${to} 秒（第 ${first}–${last} 帧，共 ${length} 秒）`,
    at: (seconds: string, frame: number) => `- 在片子里：${seconds} 秒（第 ${frame} 帧）`,
    where: (text: string) => `- 镜头和分镜：${text}`,
    motionLine: (id: string, range: string, text: string) => `- 动效 ${id}${range ? `（${range}）` : ''}：${text}`,
    unmarked: '  样片里还没有这条动效的标记，起止按它挂的镜头算',
    line: (panel: string, id: string, from: string, to: string, text: string) =>
      `- 口播 ${panel}（口播句 ID ${id}，${from} – ${to} 秒）：「${text}」`,
    file: (kind: string, path: string, from: string, to: string, code: string) =>
      `- ${kind} ${path}（${from} – ${to} 秒）${code ? `，代码位置 ${code}` : ''}`,
    video: '视频',
    audio: '声音',
    more: (count: number) => `- 另有 ${count} 个文件没列出`,
  },
  en: {
    range: 'The user selected a time range on the editor timeline:',
    shot: 'The user referenced a shot on the editor timeline:',
    panel: 'The user referenced a storyboard panel on the editor timeline:',
    segment: 'The user referenced a segment on the editor timeline:',
    motion: 'The user referenced a motion on the editor timeline:',
    moment: 'The user referenced this moment in the sample:',
    composition: (id: string) => `- Composition: ${id}`,
    span: (from: string, to: string, first: number, last: number, length: string) =>
      `- In the video: ${from} – ${to} s (frames ${first}–${last}, ${length} s)`,
    at: (seconds: string, frame: number) => `- In the video: ${seconds} s (frame ${frame})`,
    where: (text: string) => `- Shots and panels: ${text}`,
    motionLine: (id: string, range: string, text: string) => `- Motion ${id}${range ? ` (${range})` : ''}: ${text}`,
    unmarked: '  The sample has no marker for this motion yet; its range follows the shots it is attached to',
    line: (panel: string, id: string, from: string, to: string, text: string) =>
      `- Voiceover ${panel} (line ID ${id}, ${from} – ${to} s): "${text}"`,
    file: (kind: string, path: string, from: string, to: string, code: string) =>
      `- ${kind} ${path} (${from} – ${to} s)${code ? `, code location ${code}` : ''}`,
    video: 'Video',
    audio: 'Audio',
    more: (count: number) => `- ${count} more files not listed`,
  },
})
