import { bilingual } from '@dfs/contracts'

export const piCopy = bilingual({
  zh: {
    notInstalled: '本机未安装 pi：按 Pi 的说明安装（https://pi.dev），再在终端中运行 pi，用 /login 登录',
    noModels: 'Pi 没有可用的模型：在终端中运行 pi，用 /login 登录，登录后点"重新检查"',
    settingsChanged: 'Pi 的设置已更改，从本轮起按新设置重新开启会话',
    sessionMissing: '找不到 Pi 的会话文件，从本轮起开新的会话',
    badCommand: (command: string | number | null | undefined) =>
      `找不到设置里的可执行文件 ${command}或无法执行：请在设置中改为本机安装的 pi`,
    tooOld: (
      version: string | number | null | undefined,
      piMinVersion: string | number | null | undefined,
      piUpdateCommand: string | number | null | undefined,
    ) =>
      `pi ${version} 版本过旧，需要 ${piMinVersion} 以上：点"立即更新"或在终端中执行 ${piUpdateCommand}，再点"重新检查"`,
    blockedLogin: (value: string | number | null | undefined) =>
      `Pi 中 ${value} 的登录方式不能在工作台中使用：在终端中运行 pi，用 /login 换用其他登录，登录后点"重新检查"`,
    noEffort: (model: string | number | null | undefined, effort: string | number | null | undefined) =>
      `模型 ${model} 不支持推理强度 ${effort}，本轮使用模型默认值`,
    selfUpdate: 'pi 自带的更新',
    turnRunning: '上一轮尚未结束',
    turnFailed: 'Pi 本轮出错',
    startFailed: 'Pi 启动失败',
    threadClosed: '对话已关闭',
    noModel: (model: string | number | null | undefined) =>
      `Pi 中没有可用的模型 ${model}：请换用其他模型，或在终端中运行 pi 检查登录`,
    blockedModel: (provider: string | number | null | undefined) =>
      `Pi 当前模型的登录（${provider}）不能在工作台中使用：请换用其他模型`,
    extensionFailed: 'Pi 的扩展出错',
    extensionError: (extensionPath: string | number | null | undefined, value: string | number | null | undefined) =>
      `${extensionPath}：${value}`,
    notStopped: 'pi 未停止',
    listSeparator: '、',
    checkFailed: '检查 Pi 状态失败，请点“重新检查”重试',
  },
  en: {
    notInstalled:
      "pi is not installed. Install it following Pi's guide (https://pi.dev), then run pi in a terminal and sign in with /login",
    noModels: 'Pi has no usable models. Run pi in a terminal, sign in with /login, then click "Check again"',
    settingsChanged: 'Pi settings changed. A new session starts with the new settings from this turn',
    sessionMissing: "Pi's session file was not found. A new session starts from this turn",
    badCommand: (command: string | number | null | undefined) =>
      `The executable ${command} from Settings can't be found or run. Change it in Settings to the pi installed on this machine`,
    tooOld: (
      version: string | number | null | undefined,
      piMinVersion: string | number | null | undefined,
      piUpdateCommand: string | number | null | undefined,
    ) =>
      `pi ${version} is too old, ${piMinVersion} or later is needed. Click "Update now" or run ${piUpdateCommand} in a terminal, then click "Check again"`,
    blockedLogin: (value: string | number | null | undefined) =>
      `The ${value} sign-in in Pi can't be used in the console. Run pi in a terminal, switch to another sign-in with /login, then click "Check again"`,
    noEffort: (model: string | number | null | undefined, effort: string | number | null | undefined) =>
      `Model ${model} doesn't support reasoning effort ${effort}. This turn uses the model default`,
    selfUpdate: 'pi built-in update',
    turnRunning: "The previous turn hasn't finished",
    turnFailed: 'Pi failed in this turn',
    startFailed: 'Pi failed to start',
    threadClosed: 'Chat closed',
    noModel: (model: string | number | null | undefined) =>
      `Model ${model} is not available in Pi. Choose another model, or run pi in a terminal to check the sign-in`,
    blockedModel: (provider: string | number | null | undefined) =>
      `The sign-in for Pi's current model (${provider}) can't be used in the console. Choose another model`,
    extensionFailed: 'A Pi extension failed',
    extensionError: (extensionPath: string | number | null | undefined, value: string | number | null | undefined) =>
      `${extensionPath}: ${value}`,
    notStopped: "pi didn't stop",
    listSeparator: ', ',
    checkFailed: 'Checking Pi failed. Click "Check again" to retry',
  },
})
