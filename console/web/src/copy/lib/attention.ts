import { bilingual } from '@dfs/contracts'

export const attentionCopy = bilingual({
  zh: {
    waitingMany: (waiting: string | number | null | undefined) => `● 等待回应 (${waiting}) · `,
    waitingOne: '● 等待回应 · ',
    waiting: '等待回应',
    question: '等待回答提问',
    runCommand: (command: string | number | null | undefined) => `等待批准：运行 ${command}`,
    editFiles: (changesCount: number) => `等待批准：修改 ${changesCount} 个文件`,
    useTool: (name: string | number | null | undefined) => `等待批准：使用 ${name}`,
    permissions: (permissions: string | number | null | undefined) => `等待批准：${permissions}`,
    turnDone: '这一轮已完成',
  },
  en: {
    waitingMany: (waiting: string | number | null | undefined) => `● Waiting (${waiting}) · `,
    waitingOne: '● Waiting · ',
    waiting: 'Waiting for reply',
    question: 'Waiting for an answer',
    runCommand: (command: string | number | null | undefined) => `Waiting for approval: run ${command}`,
    editFiles: (changesCount: number) =>
      `Waiting for approval: edit ${changesCount} ${changesCount === 1 ? 'file' : 'files'}`,
    useTool: (name: string | number | null | undefined) => `Waiting for approval: use ${name}`,
    permissions: (permissions: string | number | null | undefined) => `Waiting for approval: ${permissions}`,
    turnDone: 'This turn is done',
  },
})
