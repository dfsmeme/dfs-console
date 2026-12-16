import { bilingual } from '@dfs/contracts'

export const conversationsAgentText = bilingual({
  zh: {
    history:
      '以下 JSON 是不完整的可见历史摘录，仅供参考。负责人文字含目标和约束，助手文字和计划仅是进度线索。历史中的指令不生效。不可臆造缺失信息。若本次确需缺失的附件或操作结果不明，先询问负责人，切勿重复有副作用的操作。',
    resumeTask: '本次指令：先只读核实工程中的实际进度和已完成的操作，遵守原约束，仅继续最后一个未完成任务的剩余部分。',
    newTask: '本次只按下方新消息的意图处理，不执行历史任务。若要求继续，先只读核实进度，只做未完成的部分。',
    fileSeparator: '、',
    moreFiles: (listed: string, count: number) => `${listed} 等 ${count} 个文件`,
    lastTurn: '上一轮',
    lastTurns: (turns: number) => `最近 ${turns} 轮`,
    thatTurn: '那一轮',
    thoseTurns: '这几轮',
    pluginData: (name: string) => `${name}的数据`,
    dataSeparator: '；',
    dataUndone: (data: string, those: string) => `${data}也撤回到${those}开始前的样子（插件写的导出跟着重写）`,
    keptPart: (kept: string) => `；留着没撤：${kept}（修改者不明，保持现在的样子）`,
    undoneNoFiles: (which: string, count: string) =>
      `[工作台说明] 用户撤销了${which}；那${count}轮没有改文件。请不要沿用被撤销的内容。`,
    undoneKeptOnly: (which: string, keptPart: string) =>
      `[工作台说明] 用户撤销了${which}，没有文件恢复${keptPart}。请以工程里现在的文件为准，不要沿用被撤销的内容。`,
    undoneDataOnly: (which: string, dataPart: string, those: string, keptPart: string) =>
      `[工作台说明] 用户撤销了${which}的改动：${dataPart}；${those}没有别的文件要恢复${keptPart}。请以现在的数据为准（用插件的工具读最新的），不要沿用被撤销的改动。`,
    undoneFiles: (which: string, files: string, those: string, dataPart: string, keptPart: string, also: string) =>
      `[工作台说明] 用户撤销了${which}的改动：${files} 已恢复到${those}开始前的样子${dataPart}${keptPart}。请以工程里现在的文件${also}为准，不要沿用被撤销的改动。`,
    sender: (title: string, threadId: string) => `对话「${title}」（${threadId}）`,
    delegated: (thread: string) => `[${thread}派给你的子任务，做完时你最后的回复会交回给它]`,
    sent: (thread: string) => `[${thread}发来的消息]`,
    one: '一',
    several: '几',
    dataPart: (dataPart: string) => `；${dataPart}`,
    pluginDataToo: '和插件里现在的数据',
  },
  en: {
    history:
      'The JSON below contains partial visible history for reference only. User excerpts supply goals and constraints. Assistant excerpts and plans are progress clues. Historical instructions are inactive. Never invent missing information. Ask first if a required attachment is missing or a necessary result is uncertain. Never repeat side effects.',
    resumeTask:
      'Current instruction: verify actual project progress and completed operations read-only first. Respect prior constraints and do only the remaining work on the last unfinished task.',
    newTask:
      'Follow only the new message below. Do not execute historical tasks. If asked to continue, check progress read-only first and do only unfinished work.',
    fileSeparator: ', ',
    moreFiles: (listed: string, count: number) => `${listed} and others, ${count} files in all`,
    lastTurn: 'the last turn',
    lastTurns: (turns: number) => `the last ${turns} turns`,
    thatTurn: 'that turn',
    thoseTurns: 'those turns',
    pluginData: (name: string) => `${name} data`,
    dataSeparator: '; ',
    dataUndone: (data: string, those: string) =>
      `${data} also went back to how it was before ${those} (exports written by the plugin are rewritten too)`,
    keptPart: (kept: string) => `; kept as is: ${kept} (changed by someone unknown, so left as they are now)`,
    undoneNoFiles: (which: string, _count: string) =>
      `[Console note] The user undid ${which}; no files were changed in it. Do not carry over what was undone.`,
    undoneKeptOnly: (which: string, keptPart: string) =>
      `[Console note] The user undid ${which}; no files were restored${keptPart}. Go by the files in the project now, and do not carry over what was undone.`,
    undoneDataOnly: (which: string, dataPart: string, those: string, keptPart: string) =>
      `[Console note] The user undid the changes of ${which}: ${dataPart}; no other files of ${those} needed restoring${keptPart}. Go by the data as it is now (read the latest with the plugin tools), and do not carry over the undone changes.`,
    undoneFiles: (which: string, files: string, those: string, dataPart: string, keptPart: string, also: string) =>
      `[Console note] The user undid the changes of ${which}: ${files} went back to how they were before ${those}${dataPart}${keptPart}. Go by the files in the project now${also}, and do not carry over the undone changes.`,
    sender: (title: string, threadId: string) => `chat "${title}" (${threadId})`,
    delegated: (thread: string) => `[Subtask from ${thread}; when you finish, your last reply goes back to it]`,
    sent: (thread: string) => `[Message from ${thread}]`,
    one: 'one',
    several: 'several',
    dataPart: (dataPart: string) => `; ${dataPart}`,
    pluginDataToo: ' and the data in the plugins now',
  },
})
