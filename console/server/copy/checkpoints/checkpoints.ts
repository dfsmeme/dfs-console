import { bilingual } from '@dfs/contracts'

export const checkpointsCopy = bilingual({
  zh: {
    notRecorded: '本轮未开始记录',
    notReady: '本轮的改动尚未整理完成',
    alreadyUndone: '本轮已撤销',
    beginTimedOut: (seconds: number) => `记录超时（${seconds} 秒）`,
    removeLock: (path: string) => `删除 ${path}`,
    uncommittedRepo: (dir: string) => `${dir} 是没有提交的 git 仓库，提交一次或加进 .gitignore`,
    unreadable: (path: string) => `${path} 无法读取，关闭占用它的程序或修改权限`,
    installGit: '未找到 git，安装后重启工作台',
  },
  en: {
    notRecorded: "This turn wasn't recorded",
    notReady: "This turn's changes are still being collected",
    alreadyUndone: 'This turn has been undone',
    beginTimedOut: (seconds: number) => `Recording timed out (${seconds} s)`,
    removeLock: (path: string) => `delete ${path}`,
    uncommittedRepo: (dir: string) => `${dir} is a git repository with no commits: commit once or add it to .gitignore`,
    unreadable: (path: string) => `${path} can't be read: close the program using it or fix its permissions`,
    installGit: 'git not found: install it and restart the console',
  },
})
