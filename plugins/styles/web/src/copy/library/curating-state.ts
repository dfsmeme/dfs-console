import { bilingual } from '@dfs/contracts'

export const curatingStateCopy = bilingual({
  zh: {
    threadDeleted: (title: string | number | null | undefined) => `对话「${title}」已经删了`,
    threadStopped: (title: string | number | null | undefined) => `对话「${title}」停了`,
    firstVersion: '整理完才存成第 1 版',
    nextVersion: (base: string | number | null | undefined) => `整理完存成新的一版，之前别处用的还是第 ${base} 版`,
    notHandedWhat: (what: string | number | null | undefined) => `还没交给助手：${what}`,
    notSavedFirst: '还没存成第 1 版',
    notSavedNext: (base: string | number | null | undefined) => `新版本还没存成，别处用的还是第 ${base} 版`,
    interruptedWhat: (state: string | number | null | undefined, kept: string | number | null | undefined) =>
      `整理中断：${state}，${kept}；暂存的改动都在，可以重新交给助手接着整理`,
    notHanded: '还没交给助手',
    interrupted: (state: string | number | null | undefined) => `整理中断：${state}`,
    curatingShort: (title: string | number | null | undefined) => `助手在对话「${title}」里整理`,
    curatingIn: (title: string, isPackage: boolean, what: string) =>
      `助手在对话「${title}」里整理${isPackage ? '新版本' : ''}，${what}`,
  },
  en: {
    threadDeleted: (title: string | number | null | undefined) => `Chat "${title}" was deleted`,
    threadStopped: (title: string | number | null | undefined) => `Chat "${title}" stopped`,
    firstVersion: 'Saved as version 1 once curation is done',
    nextVersion: (base: string | number | null | undefined) =>
      `Saved as a new version once curation is done. Version ${base} is still in use elsewhere until then`,
    notHandedWhat: (what: string | number | null | undefined) => `Not handed to the agent yet: ${what}`,
    notSavedFirst: "Version 1 isn't saved yet",
    notSavedNext: (base: string | number | null | undefined) =>
      `The new version isn't saved yet. Version ${base} is still in use elsewhere`,
    interruptedWhat: (state: string | number | null | undefined, kept: string | number | null | undefined) =>
      `Curation interrupted: ${state}. ${kept}. Draft changes are kept, so you can hand it to the agent again`,
    notHanded: 'Not handed to the agent yet',
    interrupted: (state: string | number | null | undefined) => `Curation interrupted: ${state}`,
    curatingShort: (title: string | number | null | undefined) => `The agent is curating in chat "${title}"`,
    curatingIn: (title: string, isPackage: boolean, what: string) =>
      `The agent is curating ${isPackage ? 'the new version ' : ''}in chat "${title}". ${what}`,
  },
})
