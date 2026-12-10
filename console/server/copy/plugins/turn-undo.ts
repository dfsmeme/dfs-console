import { bilingual } from '@dfs/contracts'

export const turnUndoCopy = bilingual({
  zh: {
    notRunning: (name: string | number | null | undefined) => `${name}未运行`,
    returned: (name: string | number | null | undefined, status: string | number | null | undefined) =>
      `${name}返回 ${status}`,
    badFormat: (name: string | number | null | undefined) => `${name}返回的格式无效`,
    slow: (name: string | number | null | undefined) => `${name}未及时响应`,
    unreachable: (name: string | number | null | undefined) => `无法连接${name}`,
  },
  en: {
    notRunning: (name: string | number | null | undefined) => `${name} isn't running`,
    returned: (name: string | number | null | undefined, status: string | number | null | undefined) =>
      `${name} returned ${status}`,
    badFormat: (name: string | number | null | undefined) => `${name} returned an invalid format`,
    slow: (name: string | number | null | undefined) => `${name} didn't respond in time`,
    unreachable: (name: string | number | null | undefined) => `Can't connect to ${name}`,
  },
})
