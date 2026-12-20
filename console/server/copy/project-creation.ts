import { bilingual } from '@dfs/contracts'

export const projectCreationCopy = bilingual({
  zh: {
    dirChanged: '新建项目的目录已更改，请重新打开新建项目',
    noGit: '未安装 git，请安装后重试',
    gitFailed: (value: string | number | null | undefined, message: string | number | null | undefined) =>
      `git ${value}：${message}`,
    badDir: (problem: string | number | null | undefined) => `新建项目的目录不可用：${problem}，请在设置中修改`,
    titleLimit: (titleLimit: string | number | null | undefined) => `标题只能有一行，最多 ${titleLimit} 个字`,
    exists: (shown: string | number | null | undefined) => `${shown} 已存在，请更换短名`,
    mkdirFailed: (shown: string | number | null | undefined) => `创建目录 ${shown} 失败`,
    noLeftovers: '未留下文件，排除问题后可重新新建',
    writeFailed: '写入项目文件失败',
    badRetryDir: '要重试的项目目录名无效',
    creating: (shown: string | number | null | undefined) => `${shown} 正在新建，请稍后重试以确认结果`,
    alreadyListed: (shown: string | number | null | undefined) => `${shown} 已新建并在项目列表中`,
    notRetryable: (shown: string | number | null | undefined) => `${shown} 不是未完成的新建项目，无法重试，请检查目录`,
    committed: (shown: string | number | null | undefined) => `${shown} 已提交，无需重试，请在"添加项目"中添加`,
    leftoverDir: (shown: string | number | null | undefined, dir: string | number | null | undefined) =>
      `留下未完成的项目目录 ${shown}，无法使用，排除问题后删除再新建：rm -rf "${dir}"`,
    leftoverRetry: (shown: string | number | null | undefined, dir: string | number | null | undefined) =>
      `留下未完成的项目目录 ${shown}（项目文件已写入，项目未建完），排除问题后点"重试"继续，不需要时删除：rm -rf "${dir}"`,
    gitInitFailed: (init: string | number | null | undefined) => `初始化 git 仓库失败：${init}`,
    commitFailed: (gitProblem: string | number | null | undefined) => `提交失败：${gitProblem}`,
    listFailed: '项目已新建，但加入项目列表失败',
    addByHand: (shown: string | number | null | undefined) => `项目位于 ${shown}，排除问题后在"添加项目"中添加`,
  },
  en: {
    dirChanged: 'The new projects folder changed. Reopen New project to check the path',
    noGit: 'git is not installed. Install it and try again',
    gitFailed: (value: string | number | null | undefined, message: string | number | null | undefined) =>
      `git ${value}: ${message}`,
    badDir: (problem: string | number | null | undefined) =>
      `The new projects folder can't be used: ${problem}. Change it in Settings`,
    titleLimit: (titleLimit: string | number | null | undefined) =>
      `The title is one line, up to ${titleLimit} characters`,
    exists: (shown: string | number | null | undefined) => `${shown} already exists. Use another short name`,
    mkdirFailed: (shown: string | number | null | undefined) => `Failed to create folder ${shown}`,
    noLeftovers: 'No files were left. Fix the problem and create it again',
    writeFailed: 'Failed to write the project file',
    badRetryDir: 'Invalid project folder name to retry',
    creating: (shown: string | number | null | undefined) =>
      `${shown} is being created. Retry later to check the result`,
    alreadyListed: (shown: string | number | null | undefined) => `${shown} is already created and in the project list`,
    notRetryable: (shown: string | number | null | undefined) =>
      `${shown} is not an unfinished new project, so it can't be retried. Check the folder`,
    committed: (shown: string | number | null | undefined) =>
      `${shown} is already committed, no retry needed. Add it with "Add project"`,
    leftoverDir: (shown: string | number | null | undefined, dir: string | number | null | undefined) =>
      `The unfinished project folder ${shown} was left and can't be used. Fix the problem, delete it and create it again: rm -rf "${dir}"`,
    leftoverRetry: (shown: string | number | null | undefined, dir: string | number | null | undefined) =>
      `The unfinished project folder ${shown} was left (the project file is written, the engine project isn't finished). Fix the problem and click "Retry" to continue, or delete it if not needed: rm -rf "${dir}"`,
    gitInitFailed: (init: string | number | null | undefined) => `Failed to initialize the git repository: ${init}`,
    commitFailed: (gitProblem: string | number | null | undefined) => `Commit failed: ${gitProblem}`,
    listFailed: 'The project was created, but adding it to the project list failed',
    addByHand: (shown: string | number | null | undefined) =>
      `The project is at ${shown}. Fix the problem, then add it with "Add project"`,
  },
})
