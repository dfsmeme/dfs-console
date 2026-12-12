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
      `模型 ${model} 不支持推理强度 ${effort}，本轮使用模型默认值`,
    selfUpdate: 'agy 自带的更新',
    closed: 'agy acp 已关闭',
    turnRunning: '上一轮尚未结束',
    turnFailed: 'Antigravity 本轮出错',
    noSessionNew: 'agy 未响应 session/new',
    oneShotTimeout: '起标题超时',
    noSessionId: 'agy 未返回会话 ID',
    noSessionResume: 'agy 未响应 session/resume',
    noConfigOption: (configId: string | number | null | undefined) =>
      `agy 未响应 session/set_config_option（${configId}）`,
    noModel: (model: string | number | null | undefined) => `agy 不支持模型 ${model}，请换用其他模型`,
    notStopped: 'agy 未停止',
    exited: 'agy acp 意外退出',
    threadClosed: '对话已关闭',
    noInitialize: 'agy acp 未响应 initialize',
    authTimeout: '检查 Antigravity 登录状态超时',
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
      `Model ${model} doesn't support reasoning effort ${effort}. This turn uses the model default`,
    selfUpdate: 'agy built-in update',
    closed: 'agy acp closed',
    turnRunning: "The previous turn hasn't finished",
    turnFailed: 'Antigravity failed in this turn',
    noSessionNew: "agy didn't respond to session/new",
    oneShotTimeout: 'Title generation timed out',
    noSessionId: "agy didn't return a session ID",
    noSessionResume: "agy didn't respond to session/resume",
    noConfigOption: (configId: string | number | null | undefined) =>
      `agy didn't respond to session/set_config_option (${configId})`,
    noModel: (model: string | number | null | undefined) => `agy doesn't support model ${model}. Choose another model`,
    notStopped: "agy didn't stop",
    exited: 'agy acp exited unexpectedly',
    threadClosed: 'Chat closed',
    noInitialize: "agy acp didn't respond to initialize",
    authTimeout: 'Checking the Antigravity sign-in timed out',
    checkFailed: 'Checking Antigravity failed. Click "Check again" to retry',
  },
})
