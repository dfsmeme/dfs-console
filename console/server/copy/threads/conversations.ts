import { bilingual } from '@dfs/contracts'

export const conversationsCopy = bilingual({
  zh: {
    restartTurn: '工作台已重启，本轮未完成',
    restartApproval: '工作台已重启，之前等待批准或回答的请求已作废，如需继续请重新发送消息',
    shutdown: '工作台已退出',
    undoConflict: '撤销失败：本轮修改的位置之后又被修改，请先手动处理以下位置再撤销',
    turnBusy: '本轮尚未结束，请先停止或等待完成',
    projectClosing: '此工程正在删除',
    steerBusy: '上一条插话尚未送达，请稍后再发送',
    imageType: '图片仅支持 JPEG、PNG、WebP',
    emptyMessage: '消息不能为空',
    emptyTitle: '标题不能为空',
    cardNoTurn: '对话未开始，无法添加卡片',
    worktreeLeftover: '工作树中有未合并的提交或未提交的改动，确认后再删除',
    undoKeep: '要保留的文件不在本轮修改者不明的文件中',
    undoConfirm: '本轮之后以下位置又被修改，撤销会将其一并恢复到本轮开始前的状态，之后的修改不会保留',
    busyProject: (busyCount: string | number | null | undefined, value: string | number | null | undefined) =>
      `有 ${busyCount} 个对话正在运行或等待批准，请先停止：${value}`,
    providerDisabled: (provider: string | number | null | undefined) => `${provider} 已停用，请在设置中启用后再发送`,
    threadMissing: '对话不存在',
    undoPrepareFailed: '整理本轮的改动失败，无法撤销本轮',
    unsupported: (id: string | number | null | undefined) => `不支持 ${id}`,
    worktreeGone: (cwd: string | number | null | undefined) => `工作树已不存在：${cwd}`,
    checkpointFailed: (hint: string | null) =>
      `本轮修改了文件，但开始前没能记录工程状态，不能撤销${hint ? `；${hint}` : ''}`,
    noTurnRecord: '未找到本轮的改动记录',
    fileNotChanged: '本轮未修改此文件',
    alreadyUndone: '本轮已撤销',
    notReady: '本轮的改动尚未整理完成，请稍后重试',
    noFiles: '本轮未修改文件，无需撤销',
    notLatest: '只能撤销最近的一轮，撤销更早的一轮前需先撤销其后的各轮',
    projectRunning: '此项目中有一轮正在进行，请等待结束后再撤销',
    undoing: '正在撤销…',
    undoFailed: (message: string | number | null | undefined) => `撤销失败：${message}`,
    notUndone: (value: string | number | null | undefined) => `${value}，未撤销`,
    pluginBlocked: (name: string | number | null | undefined, blocked: string | number | null | undefined) =>
      `${name}：${blocked}`,
    pluginNotUndone: (name: string | number | null | undefined, value: string | number | null | undefined) =>
      `${name}未撤销：${value}`,
    worktreeRemoveFailed: (message: string | number | null | undefined) => `工作树删除失败（${message}）`,
    failureLine: (text: string | number | null | undefined, path: string | number | null | undefined) =>
      `${text}：${path}`,
    requestGone: '请求已处理或已失效',
    busyTitle: (title: string | number | null | undefined) => `「${title}」`,
    busySeparator: '、',
    cantConnect: (name: string | number | null | undefined) => `无法连接${name}`,
    unknownReason: '原因未知',
  },
  en: {
    restartTurn: 'The console restarted, so this turn did not finish',
    restartApproval:
      'The console restarted, so pending approvals and questions were dropped. Send the message again to continue',
    shutdown: 'The console quit',
    undoConflict:
      'Undo failed: places this turn changed were changed again later. Fix the places below by hand, then undo',
    turnBusy: "This turn hasn't finished. Stop it or wait for it to finish",
    projectClosing: 'This project is being deleted',
    steerBusy: "The previous steer hasn't been delivered yet. Send again shortly",
    imageType: 'Only JPEG, PNG and WebP images are supported',
    emptyMessage: 'Message cannot be empty',
    emptyTitle: 'Title cannot be empty',
    cardNoTurn: "The chat hasn't started, so a card can't be added",
    worktreeLeftover: 'The worktree has unmerged commits or uncommitted changes. Confirm before deleting',
    undoKeep: "The files to keep are not among this turn's uncertain files",
    undoConfirm:
      'These places were changed again after this turn. Undo will restore them to before this turn, and the later changes will be lost',
    busyProject: (busyCount: string | number | null | undefined, value: string | number | null | undefined) =>
      `${busyCount} ${busyCount === 1 ? 'thread is' : 'threads are'} running or waiting for approval. Stop ${busyCount === 1 ? 'it' : 'them'} first: ${value}`,
    providerDisabled: (provider: string | number | null | undefined) =>
      `${provider} is turned off. Turn it on in Settings before sending`,
    threadMissing: 'Chat not found',
    undoPrepareFailed: "Failed to collect this turn's changes, so it can't be undone",
    unsupported: (id: string | number | null | undefined) => `${id} is not supported`,
    worktreeGone: (cwd: string | number | null | undefined) => `The worktree no longer exists: ${cwd}`,
    checkpointFailed: (hint: string | null) =>
      `This turn changed files, but the project wasn't recorded before it started, so it can't be undone${hint ? `; ${hint}` : ''}`,
    noTurnRecord: "This turn's changes were not found",
    fileNotChanged: "This turn didn't change this file",
    alreadyUndone: 'This turn has been undone',
    notReady: "This turn's changes are still being collected. Try again shortly",
    noFiles: "This turn didn't change any files, so there is nothing to undo",
    notLatest: 'Only the latest turn can be undone. Undo the later turns first',
    projectRunning: 'A turn is running in this project. Undo after it finishes',
    undoing: 'Undoing…',
    undoFailed: (message: string | number | null | undefined) => `Undo failed: ${message}`,
    notUndone: (value: string | number | null | undefined) => `${value}, not undone`,
    pluginBlocked: (name: string | number | null | undefined, blocked: string | number | null | undefined) =>
      `${name}: ${blocked}`,
    pluginNotUndone: (name: string | number | null | undefined, value: string | number | null | undefined) =>
      `${name} not undone: ${value}`,
    worktreeRemoveFailed: (message: string | number | null | undefined) => `Failed to remove the worktree (${message})`,
    failureLine: (text: string | number | null | undefined, path: string | number | null | undefined) =>
      `${text}: ${path}`,
    requestGone: 'The request was already handled or is no longer valid',
    busyTitle: (title: string | number | null | undefined) => `"${title}"`,
    busySeparator: ', ',
    cantConnect: (name: string | number | null | undefined) => `Can't connect to ${name}`,
    unknownReason: 'Unknown reason',
  },
})
