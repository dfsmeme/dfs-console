import { bilingual } from '@dfs/contracts'

export const mainCopy = bilingual({
  zh: {
    usage: '用法：pnpm dev [--port <端口>] [--base <路径前缀>] [--storage <存储目录>]',
    errorLine: (message: string | number | null | undefined) => `素材：${message}`,
    needHeader: (UPLOAD_OFFSET_HEADER: string | number | null | undefined) => `要带 ${UPLOAD_OFFSET_HEADER}`,
    badPath: '地址的格式不对',
    noSuchAsset: '素材库中没有这个素材',
    toolsHostedOnly: '素材：给助手的工具只在由工作台启动时提供',
    portInUse: (port: string | number | null | undefined) => `素材：端口 ${port} 已被占用，用 PORT 换一个`,
    url: (
      host: string | number | null | undefined,
      port: string | number | null | undefined,
      base: string | number | null | undefined,
      token: string | number | null | undefined,
    ) => `素材：http://${host}:${port}${base}?token=${token}`,
    hosted: (port: string | number | null | undefined, base: string | number | null | undefined) =>
      `素材：由工作台启动，端口 ${port}，前缀 ${base}`,
    dataDir: (dataDir: string | number | null | undefined) => `数据：${dataDir}`,
    cacheDir: (cacheDir: string | number | null | undefined) => `缓存：${cacheDir}`,
    storage: (root: string, moving: boolean) => `存储：${root}${moving ? '（正在换目录）' : ''}`,
  },
  en: {
    usage: 'Usage: pnpm dev [--port <port>] [--base <path prefix>] [--storage <storage folder>]',
    errorLine: (message: string | number | null | undefined) => `Assets: ${message}`,
    needHeader: (UPLOAD_OFFSET_HEADER: string | number | null | undefined) => `Send ${UPLOAD_OFFSET_HEADER}`,
    badPath: 'Invalid address',
    noSuchAsset: "This asset isn't in the library",
    toolsHostedOnly: 'Assets: agent tools are only provided when started by the console',
    portInUse: (port: string | number | null | undefined) => `Assets: port ${port} is in use. Set PORT to another one`,
    url: (
      host: string | number | null | undefined,
      port: string | number | null | undefined,
      base: string | number | null | undefined,
      token: string | number | null | undefined,
    ) => `Assets: http://${host}:${port}${base}?token=${token}`,
    hosted: (port: string | number | null | undefined, base: string | number | null | undefined) =>
      `Assets: started by the console, port ${port}, prefix ${base}`,
    dataDir: (dataDir: string | number | null | undefined) => `Data: ${dataDir}`,
    cacheDir: (cacheDir: string | number | null | undefined) => `Cache: ${cacheDir}`,
    storage: (root: string, moving: boolean) => `Storage: ${root}${moving ? ' (changing folder)' : ''}`,
  },
})
