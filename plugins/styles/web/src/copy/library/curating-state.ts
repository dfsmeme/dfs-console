import { bilingual } from '@dfs/contracts'

export const curatingStateCopy = bilingual({
  zh: {
    threadDeleted: (title: string | number | null | undefined) => `会话「${title}」已删除`,
    threadStopped: (title: string | number | null | undefined) => `会话「${title}」已停止`,
    firstVersion: '整理完成后保存为第 1 版',
    nextVersion: (base: string | number | null | undefined) => `整理完成后保存为新版本，在此之前仍使用第 ${base} 版`,
    notHandedWhat: (what: string | number | null | undefined) => `尚未交给助手：${what}`,
    notSavedFirst: '第 1 版尚未保存',
    notSavedNext: (base: string | number | null | undefined) => `新版本尚未保存，其他位置仍使用第 ${base} 版`,
    interruptedWhat: (state: string | number | null | undefined, kept: string | number | null | undefined) =>
      `整理中断：${state}，${kept}；暂存改动已保留，可重新交给助手继续`,
    notHanded: '尚未交给助手',
    interrupted: (state: string | number | null | undefined) => `整理中断：${state}`,
    curatingShort: (title: string | number | null | undefined) => `助手正在会话「${title}」中整理`,
    curatingIn: (title: string, isPackage: boolean, what: string) =>
      `助手正在会话「${title}」中整理${isPackage ? '新版本' : ''}，${what}`,
  },
  en: {
    threadDeleted: (title: string | number | null | undefined) => `Chat "${title}" was deleted`,
    threadStopped: (title: string | number | null | undefined) => `Chat "${title}" stopped`,
    firstVersion: 'Version 1 will be saved after curation',
    nextVersion: (base: string | number | null | undefined) =>
      `A new version will be saved after curation. Version ${base} remains in use until then`,
    notHandedWhat: (what: string | number | null | undefined) => `Not yet sent to agent: ${what}`,
    notSavedFirst: "Version 1 isn't saved yet",
    notSavedNext: (base: string | number | null | undefined) =>
      `The new version isn't saved yet. Version ${base} is still in use elsewhere`,
    interruptedWhat: (state: string | number | null | undefined, kept: string | number | null | undefined) =>
      `Curation interrupted: ${state}. ${kept}. Draft changes are kept; ask the agent to continue curating`,
    notHanded: 'Not yet sent to agent',
    interrupted: (state: string | number | null | undefined) => `Curation interrupted: ${state}`,
    curatingShort: (title: string | number | null | undefined) => `The agent is curating in chat "${title}"`,
    curatingIn: (title: string, isPackage: boolean, what: string) =>
      `The agent is curating ${isPackage ? 'the new version ' : ''}in chat "${title}". ${what}`,
  },
})
