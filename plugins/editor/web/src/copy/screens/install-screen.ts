import { bilingual } from '@dfs/contracts'

export const installScreenCopy = bilingual({
  zh: {
    editor: '剪辑',
    notInstalled: '项目未安装依赖',
    installToPreview: '安装依赖后可预览',
    missing: (value: string | number | null | undefined) => `缺少的包：${value}`,
    command: (command: string | number | null | undefined) => `命令：${command}`,
    installing: '正在安装…',
    reinstall: '重新安装',
    install: '安装依赖',
    installed: '安装成功，正在打开…',
    installFailed: '安装失败，详见日志',
    cwd: (where: string) => `运行目录：${where ? `${where}/` : '项目根目录'}`,
  },
  en: {
    editor: 'Editor',
    notInstalled: "The project's dependencies aren't installed",
    installToPreview: 'Install dependencies to preview',
    missing: (value: string | number | null | undefined) => `Missing packages: ${value}`,
    command: (command: string | number | null | undefined) => `Command: ${command}`,
    installing: 'Installing…',
    reinstall: 'Reinstall',
    install: 'Install dependencies',
    installed: 'Installed. Opening…',
    installFailed: 'Install failed. See the log',
    cwd: (where: string) => `Directory: ${where ? `${where}/` : 'project root'}`,
  },
})
