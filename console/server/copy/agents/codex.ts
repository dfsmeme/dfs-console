import { bilingual } from '@dfs/contracts'

export const codexCopy = bilingual({
  zh: {
    localLogin: '请在本机终端运行 codex login，用 ChatGPT 登录后到工作台重新检查。',
    localChanged: '本机 Codex 登录已变。请核对账号，在设置中重新选择登录来源。',
    localOnly: '请在工作台所在电脑上操作本机 Codex 登录和会话。',
    localStale: '登录来源已变，请刷新页面，核对来源后再发送。',
    localSave: '无法保存 Codex 会话关联，本轮未发出。请检查工作台存储空间和权限。',
    localHistory: '无法接续原 Codex 会话，请检查原会话记录和配置目录。工作台历史已保留。',
    testLocation: '测试登录需要独立工作台和系统账户下的 ~/.cache/dfs-test/codex-home（权限 700）',
    testLocalOnly: '测试登录模式下不开远程会话',
    testFailed: 'Codex 测试会话失败',
    testUnavailable: 'Codex 测试登录不可用',
    remoteRuntimeChanged: 'Codex 或隔离组件已变更，请重新检查后再发送',
    remoteBridge: '远程会话只能连接本机的远程项目桥接服务',
    remoteEnvironmentUnknown: '无法读取 Codex 会话的执行环境。为保护本机文件，本轮未发送',
    remoteEnvironmentOpen: '无法关闭 Codex 会话的本机执行环境。为保护本机文件，本轮未发送',
    remoteWriter: '本会话原来的 Codex 进程还没退出，本轮未发送。请稍后重试',
    remoteSignedOut: '远程项目会话需要工作台的 Codex 登录。需先在设置 → Codex 中登录',
    remoteLoginChanged: '这台工作台的 Codex 登录已变，这一轮已停止。请先核对远程项目的操作记录，再发新消息',
    remoteBreach: (kind: string) =>
      `Codex 在远程项目会话中使用了本机工具（${kind}），已停止本轮并关闭该会话的 Codex 进程`,
    notInstalled: '本机未安装 codex：在终端中安装 Codex（npm install -g @openai/codex），装好后在设置里登录',
    signedOut: 'Codex 未登录：在终端中执行 codex login，登录后点"重新检查"',
    settingsChanged: 'Codex 的设置已更改，从本轮起按新设置重新开启会话',
    badCommand: (command: string | number | null | undefined) =>
      `设置中的可执行文件 ${command} 不存在或无法执行，需改为本机安装的 codex`,
    signedOutDir: (configDir: string | number | null | undefined, configDir2: string | number | null | undefined) =>
      `Codex 在配置目录 ${configDir} 中未登录：在终端中执行 CODEX_HOME=${configDir2} codex login，登录后点"重新检查"`,
    noEffort: (model: string | number | null | undefined, effort: string | number | null | undefined) =>
      `模型 ${model} 不支持推理强度 ${effort}，本轮使用模型默认值`,
    closed: 'codex app-server 已关闭',
    turnRunning: '上一轮尚未结束',
    noTurnStart: 'Codex 未响应 turn/start',
    oneShotTimeout: '起标题超时',
    noTurnSteer: 'Codex 未响应 turn/steer',
    noSkillRoots: 'Codex 未响应 skills/extraRoots/set',
    noThreadStart: 'Codex 未响应 thread/start',
    noThreadResume: 'Codex 未响应 thread/resume',
    noThreadFork: 'Codex 未响应 thread/fork',
    exited: 'codex app-server 意外退出',
    threadClosed: '会话已关闭',
    unauthorized: 'OpenAI 拒绝这次请求（401）',
    noInitialize: 'codex app-server 未响应 initialize',
    authTimeout: '检查 Codex 登录状态超时',
    modelsTimeout: '列出 Codex 模型超时',
    checkFailed: '检查 Codex 状态失败，选择“重新检查”重试',
    preparing: 'Codex 正在整理本机会话记录（首次或升级后），可能要几分钟',
    preparingTurn: 'Codex 准备中',
    preparedTurn: 'Codex 已就绪',
    startup: {
      backfillBusy: '另一个 Codex 进程正在整理本机会话记录，完成后重试（最多约 15 分钟）',
      locked: '其他 Codex 进程正在占用工作台的本地数据。关闭多余的工作台后选择“重新检查”',
      damaged: 'Codex 本地数据库已损坏。选择“重新检查”将重建数据库并重新整理会话记录',
      quiet: 'Codex 启动时 60 秒无响应，已停止。选择“重新检查”重试',
      tooLong: 'Codex 整理会话记录已超过 10 分钟，将在后台继续。几分钟后选择“重新检查”',
      exited: 'Codex 在启动时退出。选择“重新检查”重试，若仍无法启动，查看错误详情',
    },
  },
  en: {
    localLogin: 'Run codex login on this computer, sign in with ChatGPT, then recheck in the console.',
    localChanged: 'The local Codex sign-in changed. Verify the account and reselect the sign-in source in Settings.',
    localOnly: 'Use the computer running the console to manage the local Codex sign-in and conversation.',
    localStale: 'The sign-in source changed. Refresh and verify the source before sending.',
    localSave:
      'Could not save the Codex conversation link. This turn wasn’t sent. Check console storage and permissions.',
    localHistory:
      'Could not resume the Codex conversation. Check the original records and configuration directory. Console history is preserved.',
    testLocation:
      'Test sign-in requires an isolated console and ~/.cache/dfs-test/codex-home under the system account (mode 700)',
    testLocalOnly: 'Remote chats are disabled in test sign-in mode',
    testFailed: 'Codex test session failed',
    testUnavailable: 'Codex test sign-in unavailable',
    remoteRuntimeChanged: 'Codex or its isolation components changed. Check again before sending',
    remoteBridge: 'Remote sessions can only connect to the local remote project bridge',
    remoteEnvironmentUnknown:
      "Couldn't read the Codex session's execution environment, so this turn wasn't sent to keep this computer's files untouched",
    remoteEnvironmentOpen:
      "The Codex session's local execution environment couldn't be turned off, so this turn wasn't sent to keep this computer's files untouched",
    remoteWriter:
      "This conversation's previous Codex process hasn't exited, so this turn wasn't sent. Try again shortly",
    remoteSignedOut:
      'Remote project sessions use the Codex sign-in in the console: sign in under Settings → Codex first',
    remoteLoginChanged:
      'The Codex sign-in on this console changed. This turn stopped. Check the remote project’s activity log before sending another message.',
    remoteBreach: (kind: string) =>
      `Codex used a local tool (${kind}) in a remote project session. This turn was stopped and the session's Codex process closed`,
    notInstalled:
      'codex is not installed. Install Codex in a terminal (npm install -g @openai/codex), then sign in from Settings',
    signedOut: 'Codex is not signed in. Run codex login in a terminal, then click "Check again"',
    settingsChanged: 'Codex settings changed. A new session starts with the new settings from this turn',
    badCommand: (command: string | number | null | undefined) =>
      `The executable ${command} from Settings can't be found or run. Change it in Settings to the codex installed on this machine`,
    signedOutDir: (configDir: string | number | null | undefined, configDir2: string | number | null | undefined) =>
      `Codex is not signed in for config folder ${configDir}. Run CODEX_HOME=${configDir2} codex login in a terminal, then click "Check again"`,
    noEffort: (model: string | number | null | undefined, effort: string | number | null | undefined) =>
      `Model ${model} doesn't support reasoning effort ${effort}. This turn uses the model default`,
    closed: 'codex app-server closed',
    turnRunning: "The previous turn hasn't finished",
    noTurnStart: "Codex didn't respond to turn/start",
    oneShotTimeout: 'Title generation timed out',
    noTurnSteer: "Codex didn't respond to turn/steer",
    noSkillRoots: "Codex didn't respond to skills/extraRoots/set",
    noThreadStart: "Codex didn't respond to thread/start",
    noThreadResume: "Codex didn't respond to thread/resume",
    noThreadFork: "Codex didn't respond to thread/fork",
    exited: 'codex app-server exited unexpectedly',
    threadClosed: 'Chat closed',
    unauthorized: 'OpenAI rejected this request (401)',
    noInitialize: "codex app-server didn't respond to initialize",
    authTimeout: 'Checking the Codex sign-in timed out',
    modelsTimeout: 'Listing Codex models timed out',
    checkFailed: 'Checking Codex failed. Click "Check again" to retry',
    preparing: 'Codex is organizing local chat history (first run or after an update). This may take a few minutes',
    preparingTurn: 'Codex is getting ready',
    preparedTurn: 'Codex is ready',
    startup: {
      backfillBusy:
        'Another Codex process is organizing local chat history. Try again when it finishes (up to about 15 minutes)',
      locked:
        'Another Codex process is using the console\'s local data. Close extra consoles, then click "Check again"',
      damaged: 'Codex\'s local database is damaged. Click "Check again" to rebuild it and reorganize chat history',
      quiet: 'Codex showed no activity for 60 seconds while starting and was stopped. Click "Check again" to retry',
      tooLong:
        'Codex has been organizing chat history for over 10 minutes. It will continue in the background. Click "Check again" in a few minutes',
      exited:
        'Codex exited while starting. Click "Check again" to retry. If startup still fails, see the error details',
    },
  },
})
