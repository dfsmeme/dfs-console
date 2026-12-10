import { bilingual } from '@dfs/contracts'

export const localCacheCopy = bilingual({
  zh: {
    noWorker: '无法使用 Service Worker：需 https 或本机地址，且不在隐身窗口中',
    noStorage: '无法使用浏览器存储：可能处于隐身窗口或已禁用网站数据',
    verifyFailed: (status: string | number | null | undefined) => `核对本地缓存失败：状态 ${status}`,
    registerFailed: (error: string | number | null | undefined) => `Service Worker 注册失败：${error}`,
    readFailed: (error: string | number | null | undefined) => `本地缓存读取失败：${error}`,
    failed: (error: string | number | null | undefined) => `本地缓存出错：${error}`,
  },
  en: {
    noWorker: 'Service Worker unavailable: needs https or a local address, and not a private window',
    noStorage: 'Browser storage unavailable: maybe a private window, or site data is disabled',
    verifyFailed: (status: string | number | null | undefined) => `Couldn't verify the local cache: status ${status}`,
    registerFailed: (error: string | number | null | undefined) => `Service Worker registration failed: ${error}`,
    readFailed: (error: string | number | null | undefined) => `Couldn't read the local cache: ${error}`,
    failed: (error: string | number | null | undefined) => `Local cache error: ${error}`,
  },
})
