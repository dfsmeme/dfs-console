import { bilingual } from '@dfs/contracts'

export const installCopy = bilingual({
  zh: {
    command: (command: string | number | null | undefined, cwd: string | number | null | undefined) =>
      `$ ${command}\n（在 ${cwd}）\n`,
    done: '\n安装完成\n',
    failed: (code: number | null) => `\n安装失败（退出码 ${code ?? '无'}）\n`,
  },
  en: {
    command: (command: string | number | null | undefined, cwd: string | number | null | undefined) =>
      `$ ${command}\n(in ${cwd})\n`,
    done: '\nInstalled\n',
    failed: (code: number | null) => `\nInstall failed (exit code ${code ?? 'none'})\n`,
  },
})
