import { bilingual } from '@dfs/contracts'

export const mainCopy = bilingual({
  zh: {
    usage: '用法：pnpm dev [--port <端口>] [--base <路径前缀>]',
    legacyUnreadable: (dataDir: string | number | null | undefined, message: string | number | null | undefined) =>
      `风格：旧的风格库读不出来，没有改动（${dataDir}）：${message}`,
    historyStarted: (started: string | number | null | undefined) => `风格：${started} 条风格开始记历史`,
    historyFailed: (message: string | number | null | undefined) =>
      `风格：补记第一版没有成功，库没有改动，改的时候再补：${message}`,
    originalsSaved: (styles: string | number | null | undefined) => `风格：${styles} 条风格的现有资料存成原件`,
    originalsFailed: (message: string | number | null | undefined) =>
      `风格：把现有资料存成原件没有成功，库没有改动，下次启动再试：${message}`,
    toolsHostedOnly: '风格：给助手的工具只在由工作台启动时提供',
    portInUse: (port: string | number | null | undefined) => `风格：端口 ${port} 已被占用，用 PORT 换一个`,
    url: (
      listenHost: string | number | null | undefined,
      port: string | number | null | undefined,
      base: string | number | null | undefined,
      token: string | number | null | undefined,
    ) => `风格：http://${listenHost}:${port}${base}?token=${token}`,
    hosted: (port: string | number | null | undefined, base: string | number | null | undefined) =>
      `风格：由工作台启动，端口 ${port}，前缀 ${base}`,
    dataDir: (dataDir: string | number | null | undefined) => `数据：${dataDir}`,
    cacheDir: (cacheDir: string | number | null | undefined) => `缓存：${cacheDir}`,
    migrated: (fromPrompts: boolean, added: number) => `风格：从${fromPrompts ? '提示词库' : '旧库'}变来 ${added} 条`,
  },
  en: {
    usage: 'Usage: pnpm dev [--port <port>] [--base <path prefix>]',
    legacyUnreadable: (dataDir: string | number | null | undefined, message: string | number | null | undefined) =>
      `Styles: couldn't read the old style library, nothing changed (${dataDir}): ${message}`,
    historyStarted: (started: string | number | null | undefined) => `Styles: started history for ${started} styles`,
    historyFailed: (message: string | number | null | undefined) =>
      `Styles: couldn't record the first version, the library is unchanged. It'll be recorded on the next change: ${message}`,
    originalsSaved: (styles: string | number | null | undefined) =>
      `Styles: saved existing references of ${styles} styles as originals`,
    originalsFailed: (message: string | number | null | undefined) =>
      `Styles: couldn't save existing references as originals, the library is unchanged. Will retry on next start: ${message}`,
    toolsHostedOnly: 'Styles: agent tools are only provided when started by the console',
    portInUse: (port: string | number | null | undefined) => `Styles: port ${port} is in use. Set PORT to another one`,
    url: (
      listenHost: string | number | null | undefined,
      port: string | number | null | undefined,
      base: string | number | null | undefined,
      token: string | number | null | undefined,
    ) => `Styles: http://${listenHost}:${port}${base}?token=${token}`,
    hosted: (port: string | number | null | undefined, base: string | number | null | undefined) =>
      `Styles: started by the console, port ${port}, prefix ${base}`,
    dataDir: (dataDir: string | number | null | undefined) => `Data: ${dataDir}`,
    cacheDir: (cacheDir: string | number | null | undefined) => `Cache: ${cacheDir}`,
    migrated: (fromPrompts: boolean, added: number) =>
      `Styles: converted ${added} from the ${fromPrompts ? 'prompt library' : 'old library'}`,
  },
})
