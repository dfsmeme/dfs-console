import { bilingual } from '@dfs/contracts'

export const installCopy = bilingual({
  zh: {
    stale: '工程或依赖已变化，请重新检查后再安装。',
    incomplete: '锁定版本里没有所需脚本，请核对入口里的路径。',
    command: (command: string | number | null | undefined, cwd: string | number | null | undefined) =>
      `$ ${command}\n（在 ${cwd}）\n`,
    done: '\n安装完成\n',
    failed: (code: number | null) => `\n安装失败（退出码 ${code ?? '无'}）\n`,
  },
  en: {
    stale: 'The project or dependencies changed. Check again before installing.',
    incomplete: 'The locked version does not contain the script. Check the path in the entry page.',
    command: (command: string | number | null | undefined, cwd: string | number | null | undefined) =>
      `$ ${command}\n(in ${cwd})\n`,
    done: '\nInstalled\n',
    failed: (code: number | null) => `\nInstall failed (exit code ${code ?? 'none'})\n`,
  },
})
