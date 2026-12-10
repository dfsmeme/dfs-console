import { bilingual } from '@dfs/contracts'

export const climbTargetsCopy = bilingual({
  zh: {
    notStarted: (pluginName: string | number | null | undefined, value: string | number | null | undefined) =>
      `${pluginName}没有启动${value}`,
    slow: (pluginName: string | number | null | undefined) => `${pluginName}没有及时响应`,
    unreachable: (pluginName: string | number | null | undefined) => `连不上${pluginName}`,
    refused: (pluginName: string | number | null | undefined, reason: string | number | null | undefined) =>
      `${pluginName}拒绝了请求：${reason}`,
    badScope: (pluginName: string | number | null | undefined) => `${pluginName}返回的范围格式无效`,
    badCapture: (pluginName: string | number | null | undefined) => `${pluginName}返回的截帧和检查格式无效`,
    reason: (reason: string | number | null | undefined) => `：${reason}`,
  },
  en: {
    notStarted: (pluginName: string | number | null | undefined, value: string | number | null | undefined) =>
      `${pluginName} hasn't started${value}`,
    slow: (pluginName: string | number | null | undefined) => `${pluginName} didn't respond in time`,
    unreachable: (pluginName: string | number | null | undefined) => `Can't connect to ${pluginName}`,
    refused: (pluginName: string | number | null | undefined, reason: string | number | null | undefined) =>
      `${pluginName} refused the request: ${reason}`,
    badScope: (pluginName: string | number | null | undefined) => `${pluginName} returned an invalid scope`,
    badCapture: (pluginName: string | number | null | undefined) => `${pluginName} returned invalid frames and checks`,
    reason: (reason: string | number | null | undefined) => `: ${reason}`,
  },
})
