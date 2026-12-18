import { bilingual } from '@dfs/contracts'

export const localServiceCopy = bilingual({
  zh: {
    hostOnly: '本机服务只能在这台电脑上打开的页面里管',
    notService: '这个工作台不是服务包装的',
    badMode: '停止方式不对',
    badAutostart: '登录后自启的设置不对',
    unavailable: '已有停止或换版操作，请稍后再试',
    updating: '正在换版，换完再停',
    autostartFailed: (reason: string) => `改不了登录后自启：${reason}`,
    autostartLog: (on: boolean): string => (on ? '本机服务：打开了登录后自启' : '本机服务：关上了登录后自启'),
    waitLog: (reasons: string) => `本机服务：等在跑的做完再停（${reasons}）`,
    cancelLog: '本机服务：取消了停止',
    forcedLog: (reasons: string) => `本机服务：马上停，打断了 ${reasons}`,
    stopLog: '本机服务：停止',
  },
  en: {
    hostOnly: 'The local service can only be managed from a page opened on this computer',
    notService: "This console wasn't installed from the server package",
    badMode: 'Unknown stop mode',
    badAutostart: 'Bad start-at-login setting',
    unavailable: 'A stop or update is already in progress. Try again later.',
    updating: 'An update is being installed. Stop after it finishes',
    autostartFailed: (reason: string) => `Couldn't change start at login: ${reason}`,
    autostartLog: (on: boolean): string =>
      on ? 'Local service: start at login turned on' : 'Local service: start at login turned off',
    waitLog: (reasons: string) => `Local service: stopping once running work finishes (${reasons})`,
    cancelLog: 'Local service: stop cancelled',
    forcedLog: (reasons: string) => `Local service: stopping now, interrupted ${reasons}`,
    stopLog: 'Local service: stopping',
  },
})
