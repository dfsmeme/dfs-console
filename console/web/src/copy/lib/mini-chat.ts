import { bilingual } from '@dfs/contracts'

export const miniChatCopy = bilingual({
  zh: {
    subtask: (title: string | number | null | undefined) => `子任务「${title}」`,
    plan: '计划',
    filesChanged: (filesCount: number) => `已修改 ${filesCount} 个文件`,
    undone: '已撤销上一轮的改动',
    stopped: '已停止',
    failed: '本轮出错',
    retrying: '本轮出错，正在重试…',
  },
  en: {
    subtask: (title: string | number | null | undefined) => `Subtask "${title}"`,
    plan: 'Plan',
    filesChanged: (filesCount: number) => `Changed ${filesCount} ${filesCount === 1 ? 'file' : 'files'}`,
    undone: "Undid the previous turn's changes",
    stopped: 'Stopped',
    failed: 'This turn failed',
    retrying: 'Error. Retrying…',
  },
})
