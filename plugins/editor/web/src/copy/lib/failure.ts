import { bilingual } from '@dfs/contracts'

export const failureCopy = bilingual({
  zh: {
    unreachable: '无法连接剪辑服务，剪辑可能已停止或正在重启，请稍后重试',
    unreachableShort: '无法连接剪辑服务',
    unreachableHint: '剪辑可能已停止或正在重启，请稍后重试；仍然失败时刷新页面',
    fixRetry: (message: string | number | null | undefined) => `${message}，修改后重试`,
    serverError: (value: string | number | null | undefined) => `剪辑服务异常（状态 ${value}），请稍后重试`,
    unexpected: '发生意外错误，请稍后重试；仍然失败时将详情发给助手',
    blocked: '播放失败：浏览器阻止播放，点击播放键重试',
    cantPlay: '无法播放：文件不存在或格式不受支持',
    cantPlayWhy: (error: string | number | null | undefined) => `无法播放：${error}`,
  },
  en: {
    unreachable: "Can't connect to the Editor service. Editor may have stopped or be restarting. Try again later",
    unreachableShort: "Can't connect to the Editor service",
    unreachableHint: 'Editor may have stopped or be restarting. Try again later; if it still fails, refresh the page',
    fixRetry: (message: string | number | null | undefined) => `${message}. Fix it and retry`,
    serverError: (value: string | number | null | undefined) =>
      `The Editor service failed (status ${value}). Try again later`,
    unexpected: 'Something unexpected went wrong. Try again later; if it still fails, send the details to the agent',
    blocked: 'Playback failed: the browser blocked playback. Click play to retry',
    cantPlay: "Can't play: the file doesn't exist or the format isn't supported",
    cantPlayWhy: (error: string | number | null | undefined) => `Can't play: ${error}`,
  },
})
