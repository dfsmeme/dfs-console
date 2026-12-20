import { bilingual } from '@dfs/contracts'

export const effectCuratingCopy = bilingual({
  zh: {
    threadDeleted: (title: string | number | null | undefined) => `会话「${title}」已删除`,
    threadStopped: (title: string | number | null | undefined) => `会话「${title}」已停止`,
    firstVersion: '确认后存为第 1 版',
    nextVersion: (base: string | number | null | undefined) => `保存后生成新版本，在此之前仍使用第 ${base} 版`,
    notHandedWhat: (what: string | number | null | undefined) => `尚未交给助手：${what}`,
    interruptedWhat: (state: string | number | null | undefined) =>
      `整理中断：${state}，尚未保存；暂存的描述和代码已保留，可重新交给助手继续`,
    curatingIn: (title: string | number | null | undefined, what: string | number | null | undefined) =>
      `助手正在会话「${title}」中整理，${what}`,
    notHanded: '尚未交给助手',
    interrupted: (state: string | number | null | undefined) => `整理中断：${state}`,
    curatingShort: (title: string | number | null | undefined) => `助手正在会话「${title}」中整理`,
    discardDone: '放弃失败：已保存或已放弃',
    discardFailed: (message: string | number | null | undefined) => `放弃失败：${message}`,
    discardTitle: '放弃整理「',
    discardTitleEnd: '」？',
    discardNew: '这条效果和已存原件将一并删除，无法恢复',
    discardRevise: (base: string | number | null | undefined) => `助手暂存的描述和代码会删除，效果保持第 ${base} 版`,
    cancel: '取消',
    discard: '放弃',
    handed: (value: string | number | null | undefined) => `已交给助手：${value}`,
    handFailed: '交给助手失败',
    openChatFailed: '打开会话失败',
    watchDemo: '在剪辑里看演示',
    openChat: '打开会话',
    handAgain: '重新交给助手',
    hand: '交给助手',
  },
  en: {
    threadDeleted: (title: string | number | null | undefined) => `Chat "${title}" was deleted`,
    threadStopped: (title: string | number | null | undefined) => `Chat "${title}" stopped`,
    firstVersion: 'Saved as version 1 once confirmed',
    nextVersion: (base: string | number | null | undefined) =>
      `Saving makes a new version. Version ${base} is still in use until then`,
    notHandedWhat: (what: string | number | null | undefined) => `Not yet sent to agent: ${what}`,
    interruptedWhat: (state: string | number | null | undefined) =>
      `Curation interrupted: ${state}. Nothing saved yet. Draft description and code are kept; ask the agent to continue curating`,
    curatingIn: (title: string | number | null | undefined, what: string | number | null | undefined) =>
      `The agent is curating in chat "${title}". ${what}`,
    notHanded: 'Not yet sent to agent',
    interrupted: (state: string | number | null | undefined) => `Curation interrupted: ${state}`,
    curatingShort: (title: string | number | null | undefined) => `The agent is curating in chat "${title}"`,
    discardDone: "Couldn't discard: already saved or discarded",
    discardFailed: (message: string | number | null | undefined) => `Couldn't discard: ${message}`,
    discardTitle: 'Discard curation of "',
    discardTitleEnd: '"?',
    discardNew: "This effect and its saved originals will be deleted. This can't be undone",
    discardRevise: (base: string | number | null | undefined) =>
      `The agent's draft description and code will be deleted. The effect stays at version ${base}`,
    cancel: 'Cancel',
    discard: 'Discard',
    handed: (value: string | number | null | undefined) => `Sent to agent: ${value}`,
    handFailed: "Couldn't send to agent",
    openChatFailed: "Couldn't open the chat",
    watchDemo: 'Watch demo in Editor',
    openChat: 'Open chat',
    handAgain: 'Ask agent to curate again',
    hand: 'Send to agent',
  },
})
