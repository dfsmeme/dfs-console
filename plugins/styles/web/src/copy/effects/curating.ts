import { bilingual } from '@dfs/contracts'

export const effectCuratingCopy = bilingual({
  zh: {
    threadDeleted: (title: string | number | null | undefined) => `对话「${title}」已经删了`,
    threadStopped: (title: string | number | null | undefined) => `对话「${title}」停了`,
    firstVersion: '负责人满意了才存成第 1 版',
    nextVersion: (base: string | number | null | undefined) => `存下才成新的一版，之前用的还是第 ${base} 版`,
    notHandedWhat: (what: string | number | null | undefined) => `还没交给助手：${what}`,
    interruptedWhat: (state: string | number | null | undefined) =>
      `整理中断：${state}，还没存下；暂存的描述和代码都在，可以重新交给助手接着整理`,
    curatingIn: (title: string | number | null | undefined, what: string | number | null | undefined) =>
      `助手在对话「${title}」里整理，${what}；在剪辑里看演示，在对话里说怎么调`,
    notHanded: '还没交给助手',
    interrupted: (state: string | number | null | undefined) => `整理中断：${state}`,
    curatingShort: (title: string | number | null | undefined) => `助手在对话「${title}」里整理`,
    discardDone: '放弃失败：已经存下或已放弃',
    discardFailed: (message: string | number | null | undefined) => `放弃失败：${message}`,
    discardTitle: '放弃整理「',
    discardTitleEnd: '」？',
    discardNew: '这条效果和存下的原件一起删掉，无法恢复',
    discardRevise: (base: string | number | null | undefined) => `助手暂存的描述和代码都删掉，效果保持第 ${base} 版`,
    cancel: '取消',
    discard: '放弃',
    handed: (value: string | number | null | undefined) => `已交给助手：${value}`,
    handFailed: '交给助手失败',
    openChatFailed: '打开对话失败',
    watchDemo: '在剪辑里看演示',
    openChat: '打开对话',
    handAgain: '重新交给助手',
    hand: '交给助手',
  },
  en: {
    threadDeleted: (title: string | number | null | undefined) => `Chat "${title}" was deleted`,
    threadStopped: (title: string | number | null | undefined) => `Chat "${title}" stopped`,
    firstVersion: "Saved as version 1 only once you're happy with it",
    nextVersion: (base: string | number | null | undefined) =>
      `Saving makes a new version. Version ${base} is still in use until then`,
    notHandedWhat: (what: string | number | null | undefined) => `Not handed to the agent yet: ${what}`,
    interruptedWhat: (state: string | number | null | undefined) =>
      `Curation interrupted: ${state}. Nothing saved yet. The draft description and code are kept, so you can hand it to the agent again`,
    curatingIn: (title: string | number | null | undefined, what: string | number | null | undefined) =>
      `The agent is curating in chat "${title}". ${what}. Watch the demo in Editor and say how to adjust it in the chat`,
    notHanded: 'Not handed to the agent yet',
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
    handed: (value: string | number | null | undefined) => `Handed to the agent: ${value}`,
    handFailed: "Couldn't hand to the agent",
    openChatFailed: "Couldn't open the chat",
    watchDemo: 'Watch demo in Editor',
    openChat: 'Open chat',
    handAgain: 'Hand to agent again',
    hand: 'Hand to agent',
  },
})
