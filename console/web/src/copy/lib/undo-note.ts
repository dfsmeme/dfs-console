import { bilingual } from '@dfs/contracts'

export const undoNoteCopy = bilingual({
  zh: {
    undoTurns: (turns: string | number | null | undefined) => `撤销${turns}`,
    undoNote: '撤销说明',
    listSep: '、',
    andMore: (shown: string, keptCount: number) => `${shown} 等 ${keptCount} 个文件`,
    sep: '，',
    filesRestored: (files: number) => `${files} 个文件已恢复到本轮开始前`,
    dataUndone: (data: string | number | null | undefined) => `${data}已一并撤回`,
    kept: (kept: string | number | null | undefined) => `保留未撤：${kept}（修改者不明）`,
    undoneBoth: (parts: string | number | null | undefined, keptPart: string | number | null | undefined) =>
      `已撤销本轮：${parts}；${keptPart}；下一条消息将告知助手`,
    undoneKept: (keptPart: string | number | null | undefined) => `已撤销本轮，${keptPart}；下一条消息将告知助手`,
    undoneParts: (parts: string | number | null | undefined) => `已撤销本轮：${parts}；下一条消息将告知助手`,
    undoneNothing: '已撤销本轮（未修改文件）；下一条消息将告知助手',
  },
  en: {
    undoTurns: (turns: string | number | null | undefined) => `Undo ${turns}`,
    undoNote: 'Undo note',
    listSep: ', ',
    andMore: (shown: string, keptCount: number) => `${shown} and ${keptCount - 3} more`,
    sep: ', ',
    filesRestored: (files: number) => `${files} ${files === 1 ? 'file' : 'files'} restored to before this turn`,
    dataUndone: (data: string | number | null | undefined) => `${data} undone too`,
    kept: (kept: string | number | null | undefined) => `Not undone: ${kept} (unknown editor)`,
    undoneBoth: (parts: string | number | null | undefined, keptPart: string | number | null | undefined) =>
      `Undid this turn: ${parts}; ${keptPart}. The next message tells the agent`,
    undoneKept: (keptPart: string | number | null | undefined) =>
      `Undid this turn, ${keptPart}. The next message tells the agent`,
    undoneParts: (parts: string | number | null | undefined) =>
      `Undid this turn: ${parts}. The next message tells the agent`,
    undoneNothing: 'Undid this turn (no files changed). The next message tells the agent',
  },
})
