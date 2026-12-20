import { bilingual } from '@dfs/contracts'

export const pageCopy = bilingual({
  zh: {
    emptyPanels: (n: number) => `${n} 个分镜没有口播也没有镜头`,
    loading: '正在读取镜头表…',
    loadFailed: '镜头表读取失败',
    summary: (shots: number, duration: string) => `${shots} 个镜头 · ${duration}`,
    readOnly: (reason: string | number | null | undefined) => `只读：${reason}`,
    storyboardDown: '无法连接分镜表，无法读取口播',
    absent: (id: string | number | null | undefined) => `未找到镜头 ${id}，可能已删除`,
    issues: (count: string | number | null | undefined) => `${count} 处待补全`,
    uncovered: (count: string | number | null | undefined) => `${count} 句口播未关联镜头`,
    lines: (count: string | number | null | undefined) => `${count} 个镜头的口播不匹配`,
    seams: (count: string | number | null | undefined) => `${count} 处接缝没有接缝动效`,
    spans: (count: string | number | null | undefined) => `${count} 条动效的范围不匹配`,
    untimed: (count: string | number | null | undefined) => `${count} 个无口播镜头未设置时长`,
    at: (codes: readonly string[]) => `：${codes.join('、')}`,
    handFill: '交给助手补全',
    fillTitle: '补全镜头表',
    designTitle: (list: string) => `重画 ${list}`,
    unread: (count: string | number | null | undefined) => `${count} 处新改动`,
    readAll: '全部标为已读',
    empty: '暂无镜头',
    emptyHint: '在分镜表中选择分镜后点击「设计镜头」，或让助手按「做设计」拆分镜头',
    handDesign: '交给助手设计镜头',
    designAll: '照分镜表设计镜头',
    editMotion: '修改动效',
    title: '镜头表',
  },
  en: {
    emptyPanels: (n: number) => `${n} ${n === 1 ? 'panel has' : 'panels have'} neither voiceover nor shots`,
    loading: 'Loading the shot list…',
    loadFailed: "Couldn't load the shot list",
    summary: (shots: number, duration: string) => `${shots} ${shots === 1 ? 'shot' : 'shots'} · ${duration}`,
    readOnly: (reason: string | number | null | undefined) => `Read-only: ${reason}`,
    storyboardDown: "Can't connect to the storyboard to load the voiceover",
    absent: (id: string | number | null | undefined) => `Shot ${id} wasn't found; it may have been deleted`,
    issues: (count: string | number | null | undefined) => `${count} ${count === 1 ? 'issue' : 'issues'} to resolve`,
    uncovered: (count: string | number | null | undefined) =>
      `${count} ${count === 1 ? 'line has' : 'lines have'} no linked shot`,
    lines: (count: string | number | null | undefined) =>
      `${count} ${count === 1 ? 'shot has' : 'shots have'} mismatched lines`,
    seams: (count: string | number | null | undefined) =>
      `${count} ${count === 1 ? 'seam has' : 'seams have'} no seam motion`,
    spans: (count: string | number | null | undefined) =>
      `${count} ${count === 1 ? 'motion has an invalid range' : 'motions have invalid ranges'}`,
    untimed: (count: string | number | null | undefined) =>
      `${count} ${count === 1 ? 'shot has' : 'shots have'} no voiceover or duration set`,
    at: (codes: readonly string[]) => `: ${codes.join(', ')}`,
    handFill: 'Ask agent to fill gaps',
    fillTitle: 'Fill in the shot list',
    designTitle: (list: string) => `Redraw ${list}`,
    unread: (count: string | number | null | undefined) => `${count} new ${count === 1 ? 'change' : 'changes'}`,
    readAll: 'Mark all as read',
    empty: 'No shots yet',
    emptyHint:
      'Select panels in the storyboard and choose "Design shots", or ask the agent to use the "Design shots" skill',
    handDesign: 'Ask agent to design shots',
    designAll: 'Design shots from the storyboard',
    editMotion: 'Edit motion',
    title: 'Shot list',
  },
})
