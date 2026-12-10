import { bilingual } from '@dfs/contracts'

export const threadActionsCopy = bilingual({
  zh: {
    threadGone: '对话已删除',
    projectGone: '工程已删除',
    actions: { archive: '归档', delete: '删除' },
    running: (action: string) => `助手正在运行，请先停止再${action}`,
    waiting: (action: string) => `助手正在等待批准或回答，请先停止再${action}`,
    children: (action: string, titles: string) => `子对话正在运行，请先停下再${action}：${titles}`,
    childTitle: (title: string) => `「${title}」`,
    childSeparator: '、',
    undoing: '工程正在撤销，请稍后再删除',
  },
  en: {
    threadGone: 'Thread deleted',
    projectGone: 'Project deleted',
    actions: { archive: 'archive', delete: 'delete' },
    running: (action: string) => `The agent is running. Stop it before you ${action}`,
    waiting: (action: string) => `The agent is waiting for approval or an answer. Stop it before you ${action}`,
    children: (action: string, titles: string) =>
      `Child threads are running. Stop them before you ${action}: ${titles}`,
    childTitle: (title: string) => `"${title}"`,
    childSeparator: ', ',
    undoing: 'The project is being undone. Try deleting again later',
  },
})
