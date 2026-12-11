import { bilingual } from '@dfs/contracts'

export const hostClientCopy = bilingual({
  zh: {
    noAssets: '无法连接素材库：在工作台中打开剪辑后可用',
    consoleBad: (status: string | number | null | undefined) => `工作台响应异常（状态 ${status}）`,
    badStatus: (status: string | number | null | undefined) => `响应异常（状态 ${status}）`,
  },
  en: {
    noAssets: "Can't connect to the asset library: available once Editor is open in the console",
    consoleBad: (status: string | number | null | undefined) => `The console responded unexpectedly (status ${status})`,
    badStatus: (status: string | number | null | undefined) => `Unexpected response (status ${status})`,
  },
})
