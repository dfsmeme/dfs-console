import { bilingual } from '@dfs/contracts'

export const materialCopy = bilingual({
  zh: {
    source: (value: string) => `出处：${value}`,
    scope: (value: string) => `适用范围：${value}`,
    use: (value: string) => `用法：${value}`,
    goal: (value: string) => `实测目标：${value}`,
    page: (value: string) => `实测页面：${value}`,
    app: (value: string) => `实测软件：${value}`,
    passed: (value: boolean): string => (value ? '实测结果：达成' : '实测结果：未达成'),
    step: (index: number, at: string, action: string, result: string) =>
      `${index}. ${at ? `[${at}] ` : ''}${action} → ${result}`,
  },
  en: {
    source: (value: string) => `Source: ${value}`,
    scope: (value: string) => `Applies to: ${value}`,
    use: (value: string) => `Use: ${value}`,
    goal: (value: string) => `Test goal: ${value}`,
    page: (value: string) => `Tested page: ${value}`,
    app: (value: string) => `Tested app: ${value}`,
    passed: (value: boolean): string => (value ? 'Test result: achieved' : 'Test result: not achieved'),
    step: (index: number, at: string, action: string, result: string) =>
      `${index}. ${at ? `[${at}] ` : ''}${action} → ${result}`,
  },
})
