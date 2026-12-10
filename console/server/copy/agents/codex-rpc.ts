import { bilingual } from '@dfs/contracts'

export const codexRpcCopy = bilingual({
  zh: {
    startFailed: (name: string | number | null | undefined, message: string | number | null | undefined) =>
      `${name} 启动失败（${message}）`,
    exited: (name: string | number | null | undefined, code: string | number | null | undefined) =>
      `${name} 已退出（${code}）`,
  },
  en: {
    startFailed: (name: string | number | null | undefined, message: string | number | null | undefined) =>
      `${name} failed to start (${message})`,
    exited: (name: string | number | null | undefined, code: string | number | null | undefined) =>
      `${name} exited (${code})`,
  },
})
