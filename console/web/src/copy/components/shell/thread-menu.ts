import { bilingual } from '@dfs/contracts'

export const threadMenuCopy = bilingual({
  zh: {
    pinFailed: '置顶失败',
    unpinFailed: '取消置顶失败',
    archiveFailed: '归档失败',
    unarchiveFailed: '取消归档失败',
    link: '链接',
    unmerged: '以下改动尚未合回主目录',
    deleteFailed: '删除失败',
    worktreeDeleteFailed: '工作树删除失败',
    cancel: '取消',
    discard: '放弃',
    deleting: '正在删除…',
    deleteAnyway: '仍然删除',
    delete: '删除',
  },
  en: {
    pinFailed: "Couldn't pin",
    unpinFailed: "Couldn't unpin",
    archiveFailed: "Couldn't archive",
    unarchiveFailed: "Couldn't unarchive",
    link: 'link',
    unmerged: "These changes haven't been merged back into the main folder",
    deleteFailed: "Couldn't delete",
    worktreeDeleteFailed: "Couldn't delete the worktree",
    cancel: 'Cancel',
    discard: 'Discard',
    deleting: 'Deleting…',
    deleteAnyway: 'Delete anyway',
    delete: 'Delete',
  },
})
