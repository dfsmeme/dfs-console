import { bilingual } from '@dfs/contracts'

export const threadMenuCopy = bilingual({
  zh: {
    openTab: '在浏览器新标签页打开',
    rename: '重命名',
    pin: '置顶',
    unpin: '取消置顶',
    newThread: '在此项目新建会话',
    copyLink: '复制链接',
    archive: '归档',
    unarchive: '取消归档',
    delete: '删除',
    discardDraft: '放弃草稿',
    onlyProject: '只看这个项目的会话',
    markUnseen: '标为未看',
    retitle: '重新起标题',
    dismiss: '忽略提醒',
    draft: '草稿',
    deleteTitle: (title: string | number | null | undefined) => `删除「${title}」？`,
    deleteWorktree: (branch: string | number | null | undefined) =>
      `会话的消息、撤销记录、工作树和分支 ${branch} 将被删除，无法恢复；主目录中的文件不受影响`,
    deletePlain: '会话的消息和撤销记录将被删除，无法恢复；工程中的文件不受影响',
    andMore: (count: string | number | null | undefined) => `等 ${count} 个`,
    commits: (commitCount: number) => `${commitCount} 个提交未合并`,
    uncommitted: (uncommittedCount: number) => `${uncommittedCount} 个文件的改动未提交`,
    discardTitle: '放弃草稿？',
    discardDesc: '输入框中的草稿、卡片和尚未告知助手的直接修改将被丢弃；工程中的文件不受影响',
  },
  en: {
    openTab: 'Open in new browser tab',
    rename: 'Rename',
    pin: 'Pin',
    unpin: 'Unpin',
    newThread: 'New chat in this project',
    copyLink: 'Copy link',
    archive: 'Archive',
    unarchive: 'Unarchive',
    delete: 'Delete',
    discardDraft: 'Discard draft',
    onlyProject: "Show only this project's chats",
    markUnseen: 'Mark as unread',
    retitle: 'Write a new title',
    dismiss: 'Dismiss alert',
    draft: 'Draft',
    deleteTitle: (title: string | number | null | undefined) => `Delete "${title}"?`,
    deleteWorktree: (branch: string | number | null | undefined) =>
      `The chat's messages, undo history, worktree and branch ${branch} will be deleted and can't be restored. Files in the main folder aren't affected`,
    deletePlain:
      "The chat's messages and undo history will be deleted and can't be restored. Files in the project aren't affected",
    andMore: (count: string | number | null | undefined) => `and ${count} more`,
    commits: (commitCount: number) => `${commitCount} unmerged ${commitCount === 1 ? 'commit' : 'commits'}`,
    uncommitted: (uncommittedCount: number) =>
      `Uncommitted changes in ${uncommittedCount} ${uncommittedCount === 1 ? 'file' : 'files'}`,
    discardTitle: 'Discard draft?',
    discardDesc:
      "The draft, cards and edits the agent hasn't been told about will be discarded. Files in the project aren't affected",
  },
})
