import { bilingual } from '@dfs/contracts'

export const antigravityCopy = bilingual({
  zh: {
    notInstalled:
      '本机未安装 agy：按 Google 的说明安装 Antigravity CLI（https://antigravity.google/docs/cli），再在终端中运行 agy 登录',
    signedOut: 'Antigravity 未登录：在终端中运行 agy 登录，登录后点"重新检查"',
    settingsChanged: 'Antigravity 的设置已更改，从本轮起按新设置重新开启会话',
    badCommand: (command: string | number | null | undefined) =>
      `找不到设置里的可执行文件 ${command}或无法执行：请在设置中改为本机安装的 agy`,
    tooOld: (
      version: string | number | null | undefined,
      agyMinVersion: string | number | null | undefined,
      agyUpdateCommand: string | number | null | undefined,
    ) => `agy ${version} 版本过旧，需要 ${agyMinVersion} 以上：在终端中执行 ${agyUpdateCommand} 升级，再点"重新检查"`,
    noEffort: (model: string | number | null | undefined, effort: string | number | null | undefined) =>
      `无法确认 ${model} 使用推理强度 ${effort}，请重新选择后发送`,
    selfUpdate: 'agy 自带的更新',
    closed: 'agy acp 已关闭',
    turnRunning: '上一轮尚未结束',
    turnFailed: 'Antigravity 本轮出错',
    noSessionNew: 'agy 未响应 session/new',
    oneShotTimeout: '起标题超时',
    noSessionId: 'agy 未返回会话 ID',
    sessionConflict: 'agy 返回了冲突的会话 ID，请重试',
    noSessionResume: 'agy 未响应 session/resume',
    noConfigOption: (configId: string | number | null | undefined) =>
      `agy 未响应 session/set_config_option（${configId}）`,
    conflictingConfig: 'agy 报告的模型或推理强度不一致，请重新选择后发送',
    noModel: (model: string | number | null | undefined) => `无法确认 agy 使用模型 ${model}，请重新选择后发送`,
    notStopped: 'agy 未停止',
    exited: 'agy acp 意外退出',
    threadClosed: '会话已关闭',
    noInitialize: 'agy acp 未响应 initialize',
    checkFailed: '检查 Antigravity 状态失败，请点“重新检查”重试',
  },
  en: {
    notInstalled:
      "agy is not installed. Install the Antigravity CLI following Google's guide (https://antigravity.google/docs/cli), then run agy in a terminal to sign in",
    signedOut: 'Antigravity is not signed in. Run agy in a terminal to sign in, then click "Check again"',
    settingsChanged: 'Antigravity settings changed. A new session starts with the new settings from this turn',
    badCommand: (command: string | number | null | undefined) =>
      `The executable ${command} from Settings can't be found or run. Change it in Settings to the agy installed on this machine`,
    tooOld: (
      version: string | number | null | undefined,
      agyMinVersion: string | number | null | undefined,
      agyUpdateCommand: string | number | null | undefined,
    ) =>
      `agy ${version} is too old, ${agyMinVersion} or later is needed. Run ${agyUpdateCommand} in a terminal to update, then click "Check again"`,
    noEffort: (model: string | number | null | undefined, effort: string | number | null | undefined) =>
      `Could not verify reasoning effort ${effort} for ${model}. Choose an effort before sending again.`,
    selfUpdate: 'agy built-in update',
    closed: 'agy acp closed',
    turnRunning: "The previous turn hasn't finished",
    turnFailed: 'Antigravity failed in this turn',
    noSessionNew: "agy didn't respond to session/new",
    oneShotTimeout: 'Title generation timed out',
    noSessionId: "agy didn't return a session ID",
    sessionConflict: 'agy returned a conflicting session ID. Please try again.',
    noSessionResume: "agy didn't respond to session/resume",
    noConfigOption: (configId: string | number | null | undefined) =>
      `agy didn't respond to session/set_config_option (${configId})`,
    conflictingConfig: 'agy reported conflicting model or effort settings. Check your selection before sending again.',
    noModel: (model: string | number | null | undefined) =>
      `Could not verify agy model ${model}. Choose a model before sending again.`,
    notStopped: "agy didn't stop",
    exited: 'agy acp exited unexpectedly',
    threadClosed: 'Chat closed',
    noInitialize: "agy acp didn't respond to initialize",
    checkFailed: 'Checking Antigravity failed. Click "Check again" to retry',
  },
})
