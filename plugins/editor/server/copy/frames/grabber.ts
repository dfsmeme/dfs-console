import { bilingual } from '@dfs/contracts'

export const grabberCopy = bilingual({
  zh: {
    notInstalled: (value: string | number | null | undefined) =>
      `项目还没装依赖（缺 ${value}）。先在剪辑视图里点"安装依赖"，装好再截帧`,
    exitCode: (code: string | number | null | undefined) => `退出码 ${code}`,
    signal: (signal: string | number | null | undefined) => `信号 ${signal}`,
    exited: (reason: string | number | null | undefined) => `截帧进程意外退出（${reason}）`,
    alreadyExited: '截帧进程已经退出',
    timeout: (value: string | number | null | undefined) => `截帧超过 ${value} 秒没有完成`,
  },
  en: {
    notInstalled: (value: string | number | null | undefined) =>
      `The project's dependencies aren't installed (missing ${value}). Click "Install dependencies" in the Editor view first, then grab frames`,
    exitCode: (code: string | number | null | undefined) => `exit code ${code}`,
    signal: (signal: string | number | null | undefined) => `signal ${signal}`,
    exited: (reason: string | number | null | undefined) => `The frame grab process exited unexpectedly (${reason})`,
    alreadyExited: 'The frame grab process has already exited',
    timeout: (value: string | number | null | undefined) => `Frame grab didn't finish within ${value}s`,
  },
})
