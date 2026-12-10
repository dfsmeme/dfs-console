import { bilingual } from '@dfs/contracts'

export const benchCopy = bilingual({
  zh: {
    shotFailedWith: (reason: string | number | null | undefined) => `HyperFrames 截图失败：${reason}`,
    shotFailed: 'HyperFrames 截图失败',
    shotTimeout: 'HyperFrames 截图超时',
    demoTimeout: (value: string | number | null | undefined) => `渲演示超时（${value} 秒）`,
    demoFailed: (value: string | number | null | undefined) => `渲演示失败${value}`,
    demoFailedWith: (message: string | number | null | undefined) => `渲演示失败：${message}`,
  },
  en: {
    shotFailedWith: (reason: string | number | null | undefined) => `HyperFrames screenshot failed: ${reason}`,
    shotFailed: 'HyperFrames screenshot failed',
    shotTimeout: 'HyperFrames screenshot timed out',
    demoTimeout: (value: string | number | null | undefined) => `Demo render timed out (${value} seconds)`,
    demoFailed: (value: string | number | null | undefined) => `Demo render failed${value}`,
    demoFailedWith: (message: string | number | null | undefined) => `Demo render failed: ${message}`,
  },
})
