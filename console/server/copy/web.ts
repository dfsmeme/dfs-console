import { bilingual } from '@dfs/contracts'

export const webCopy = bilingual({
  zh: {
    devMode:
      '工作台界面还没打包（没有 console/dist/index.html），这次用 Vite 开发模式提供界面，手机上会慢；在仓库根目录运行 pnpm build 后重启工作台',
    notFound: '没有这个文件',
    readFailed: '读取界面文件失败',
  },
  en: {
    devMode:
      "The console UI isn't built (no console/dist/index.html), so this time Vite dev mode serves it, which is slow on phones. Run pnpm build in the repository root, then restart the console",
    notFound: 'File not found',
    readFailed: 'Failed to read the UI file',
  },
})
