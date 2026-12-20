import { bilingual } from '@dfs/contracts'

export const threadActionsCopy = bilingual({
  zh: {
    threadGone: '会话已删除',
    projectGone: '项目已删除',
    actions: { archive: '归档', delete: '删除' },
    running: (action: string) => `助手正在运行，请先停止再${action}`,
    waiting: (action: string) => `助手正在等待批准或回答，请先停止再${action}`,
    children: (action: string, titles: string) => `子会话正在运行，请先停止再${action}：${titles}`,
    childTitle: (title: string) => `「${title}」`,
    childSeparator: '、',
    undoing: '项目正在撤销更改，撤销完成后可删除',
  },
  en: {
    threadGone: 'Chat deleted',
    projectGone: 'Project deleted',
    actions: { archive: 'archive', delete: 'delete' },
    running: (action: string) => `The agent is running. Stop it first to ${action}`,
    waiting: (action: string) => `The agent is waiting for approval or an answer. Stop it first to ${action}`,
    children: (action: string, titles: string) => `Child chats are running. Stop them first to ${action}: ${titles}`,
    childTitle: (title: string) => `"${title}"`,
    childSeparator: ', ',
    undoing: 'Undo in progress. Wait for it to finish before deleting the project',
  },
})
