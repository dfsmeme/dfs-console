import { bilingual } from '@dfs/contracts'

export const codexCopy = bilingual({
  zh: {
    notInstalled: '本机未安装 codex：在终端中安装 Codex（npm install -g @openai/codex），装好后在设置里登录',
    signedOut: 'Codex 未登录：在终端中执行 codex login，登录后点"重新检查"',
    settingsChanged: 'Codex 的设置已更改，从本轮起按新设置重新开启会话',
    badCommand: (command: string | number | null | undefined) =>
      `找不到设置里的可执行文件 ${command}或无法执行：请在设置中改为本机安装的 codex`,
    signedOutDir: (configDir: string | number | null | undefined, configDir2: string | number | null | undefined) =>
      `Codex 在配置目录 ${configDir} 中未登录：在终端中执行 CODEX_HOME=${configDir2} codex login，登录后点"重新检查"`,
    noEffort: (model: string | number | null | undefined, effort: string | number | null | undefined) =>
      `模型 ${model} 不支持推理强度 ${effort}，本轮使用模型默认值`,
    closed: 'codex app-server 已关闭',
    turnRunning: '上一轮尚未结束',
    noTurnStart: 'Codex 未响应 turn/start',
    noTurnSteer: 'Codex 未响应 turn/steer',
    noSkillRoots: 'Codex 未响应 skills/extraRoots/set',
    noThreadStart: 'Codex 未响应 thread/start',
    noThreadResume: 'Codex 未响应 thread/resume',
    noThreadFork: 'Codex 未响应 thread/fork',
    exited: 'codex app-server 意外退出',
    threadClosed: '对话已关闭',
    unauthorized: 'OpenAI 拒绝了这次请求（401）',
    noInitialize: 'codex app-server 未响应 initialize',
    authTimeout: '检查 Codex 登录状态超时',
    modelsTimeout: '列出 Codex 模型超时',
    checkFailed: '检查 Codex 状态失败，请点“重新检查”重试',
  },
  en: {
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
  },
})
