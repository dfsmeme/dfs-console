import { bilingual } from '@dfs/contracts'

export const projectDeleteCopy = bilingual({
  zh: {
    notStarted: (name: string | number | null | undefined, value: string | number | null | undefined) =>
      `${name}未启动${value}`,
    notStartedReason: (name: string | number | null | undefined, reason: string | number | null | undefined) =>
      `${name}未启动：${reason}`,
    returned: (name: string | number | null | undefined, status: string | number | null | undefined) =>
      `${name}返回 ${status}`,
    badFormat: (name: string | number | null | undefined) => `${name}返回的格式无效`,
    slow: (name: string | number | null | undefined) => `${name}未及时响应`,
    unreachable: (name: string | number | null | undefined) => `无法连接${name}`,
    reason: (reason: string | number | null | undefined) => `：${reason}`,
  },
  en: {
    notStarted: (name: string | number | null | undefined, value: string | number | null | undefined) =>
      `${name} didn't start${value}`,
    notStartedReason: (name: string | number | null | undefined, reason: string | number | null | undefined) =>
      `${name} didn't start: ${reason}`,
    returned: (name: string | number | null | undefined, status: string | number | null | undefined) =>
      `${name} returned ${status}`,
    badFormat: (name: string | number | null | undefined) => `${name} returned an invalid format`,
    slow: (name: string | number | null | undefined) => `${name} didn't respond in time`,
    unreachable: (name: string | number | null | undefined) => `Can't connect to ${name}`,
    reason: (reason: string | number | null | undefined) => `: ${reason}`,
  },
})
