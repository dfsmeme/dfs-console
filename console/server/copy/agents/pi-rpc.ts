import { bilingual } from '@dfs/contracts'

export const piRpcCopy = bilingual({
  zh: {
    noResponse: (name: string | number | null | undefined) => `pi 未响应 ${name}`,
    rejected: (command: string | number | null | undefined) => `pi 拒绝了 ${command}`,
    startFailed: (message: string | number | null | undefined) => `pi 启动失败（${message}）`,
    exited: (code: string | number | null | undefined) => `pi 已退出（${code}）`,
  },
  en: {
    noResponse: (name: string | number | null | undefined) => `pi didn't respond to ${name}`,
    rejected: (command: string | number | null | undefined) => `pi rejected ${command}`,
    startFailed: (message: string | number | null | undefined) => `pi failed to start (${message})`,
    exited: (code: string | number | null | undefined) => `pi exited (${code})`,
  },
})
