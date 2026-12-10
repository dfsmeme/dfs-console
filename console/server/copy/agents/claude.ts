import { bilingual } from '@dfs/contracts'

export const claudeCopy = bilingual({
  zh: {
    settingsChanged: 'Claude 的设置已更改，从本轮起按新设置重新开启会话',
    releaseNeedsKey:
      '发布版的 Claude 要用你自己的 API key 或云厂商：在设置的 Provider › Claude 里选好登录方式、填好再用',
    badCommand: (command: string | number | null | undefined) =>
      `找不到设置里的可执行文件 ${command}或无法执行：请在设置中改为本机安装的 claude`,
    notInstalled: (claudeInstallCommand: string | number | null | undefined) =>
      `本机未安装 claude：在终端中安装 Claude Code（${claudeInstallCommand}）`,
    authUnusable: (mode: string | number | null | undefined) =>
      `Claude 用不了设置里的${mode}：在设置的 Provider › Claude 里检查填的值，改好后点"重新检查"`,
    authMissing: (mode: string | number | null | undefined, value: string | number | null | undefined) =>
      `登录方式是${mode}，还没填${value}：在设置的 Provider › Claude 里填好再用`,
    apiKey: (apiKeySource: string | number | null | undefined) => `API key（${apiKeySource}）`,
    noApiKey: '没有 API key',
    noAccountInfo: '没有报登录信息',
    authMismatch: (mode: string | number | null | undefined, reported: string | number | null | undefined) =>
      `Claude 没有用上设置里的${mode}（claude 报的是：${reported}）：看看 ~/.claude/settings.json 的 env、apiKeyHelper 是不是盖过了它`,
    gateway: '企业网关',
    turnFailed: (subtype: string | number | null | undefined) => `Claude 本轮出错（${subtype}）`,
    turnRunning: '上一轮尚未结束',
    authModeTimeout: '检查 Claude 登录方式超时',
    modeDowngraded: (requested: string | number | null | undefined, actual: string | number | null | undefined) =>
      `Claude 的设置不允许"${requested}"，这个对话按"${actual}"运行`,
    exited: 'Claude Code 意外退出',
    traitsFailed: (message: string | number | null | undefined) => `推理强度、速度、Ultracode 修改失败：${message}`,
    threadClosed: '对话已关闭',
    noVersion: 'claude 运行失败：claude --version 无输出，请在终端中运行 claude 查看错误',
    authTimeout: '检查 Claude 登录状态超时',
    checkFailed: '检查 Claude 登录状态失败，请点“重新检查”重试',
    listSeparator: '、',
  },
  en: {
    settingsChanged: 'Claude settings changed. A new session starts with the new settings from this turn',
    releaseNeedsKey:
      'The release build of Claude needs your own API key or a cloud provider. Choose the sign-in method and fill it in under Settings › Provider › Claude',
    badCommand: (command: string | number | null | undefined) =>
      `The executable ${command} from Settings can't be found or run. Change it in Settings to the claude installed on this machine`,
    notInstalled: (claudeInstallCommand: string | number | null | undefined) =>
      `claude is not installed. Install Claude Code in a terminal (${claudeInstallCommand})`,
    authUnusable: (mode: string | number | null | undefined) =>
      `Claude can't use the ${mode} from Settings. Check the values under Settings › Provider › Claude, then click "Check again"`,
    authMissing: (mode: string | number | null | undefined, value: string | number | null | undefined) =>
      `The sign-in method is ${mode}, but ${value} is not filled in. Fill it in under Settings › Provider › Claude first`,
    apiKey: (apiKeySource: string | number | null | undefined) => `API key (${apiKeySource})`,
    noApiKey: 'No API key',
    noAccountInfo: 'No sign-in info reported',
    authMismatch: (mode: string | number | null | undefined, reported: string | number | null | undefined) =>
      `Claude isn't using the ${mode} from Settings (claude reports: ${reported}). Check whether env or apiKeyHelper in ~/.claude/settings.json overrides it`,
    gateway: 'Enterprise gateway',
    turnFailed: (subtype: string | number | null | undefined) => `Claude failed in this turn (${subtype})`,
    turnRunning: "The previous turn hasn't finished",
    authModeTimeout: 'Checking the Claude sign-in method timed out',
    modeDowngraded: (requested: string | number | null | undefined, actual: string | number | null | undefined) =>
      `Claude's settings don't allow "${requested}", so this chat runs as "${actual}"`,
    exited: 'Claude Code exited unexpectedly',
    traitsFailed: (message: string | number | null | undefined) =>
      `Failed to change reasoning effort, speed or Ultracode: ${message}`,
    threadClosed: 'Chat closed',
    noVersion: 'claude failed to run: claude --version printed nothing. Run claude in a terminal to see the error',
    authTimeout: 'Checking the Claude sign-in timed out',
    checkFailed: 'Checking Claude failed. Click "Check again" to retry',
    listSeparator: ', ',
  },
})
