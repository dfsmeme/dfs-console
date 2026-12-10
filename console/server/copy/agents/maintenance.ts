import { bilingual } from '@dfs/contracts'

export const maintenanceCopy = bilingual({
  zh: {
    official: '官方安装脚本',
    bun: 'Bun 全局',
    pnpm: 'pnpm 全局',
    yarn: 'Yarn 全局',
    npm: 'npm 全局',
    unknown: '无法识别',
    updateNow: (latest: string | number | null | undefined) => `有新版本 ${latest}，可立即更新或在终端中执行以下命令`,
    updateWith: (latest: string | number | null | undefined, method: string | number | null | undefined) =>
      `有新版本 ${latest}，通过 ${method} 安装，请在终端中执行以下命令更新`,
    updateManually: (latest: string | number | null | undefined) => `有新版本 ${latest}，请用安装它的工具更新`,
  },
  en: {
    official: 'Official install script',
    bun: 'Bun global',
    pnpm: 'pnpm global',
    yarn: 'Yarn global',
    npm: 'npm global',
    unknown: 'Unknown',
    updateNow: (latest: string | number | null | undefined) =>
      `Version ${latest} is available. Update now, or run the command below in a terminal`,
    updateWith: (latest: string | number | null | undefined, method: string | number | null | undefined) =>
      `Version ${latest} is available, installed with ${method}. Run the command below in a terminal to update`,
    updateManually: (latest: string | number | null | undefined) =>
      `Version ${latest} is available. Update it with the tool you installed it with`,
  },
})
