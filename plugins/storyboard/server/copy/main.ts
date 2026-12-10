import { bilingual } from '@dfs/contracts'

export const mainCopy = bilingual({
  zh: {
    usage: '用法：pnpm dev --repo <项目目录> [--port <端口>] [--base <路径前缀>]',
    toolsHosted: '分镜：给助手的工具只在由工作台启动时提供',
    portTaken: (port: string | number | null | undefined) => `分镜：端口 ${port} 已被占用，用 PORT 换一个`,
    url: (
      host: string | number | null | undefined,
      port: string | number | null | undefined,
      base: string | number | null | undefined,
      token: string | number | null | undefined,
    ) => `分镜：http://${host}:${port}${base}?token=${token}`,
    hosted: (port: string | number | null | undefined, base: string | number | null | undefined) =>
      `分镜：由工作台启动，端口 ${port}，前缀 ${base}`,
    projectDir: (repoDir: string | number | null | undefined) => `项目目录：${repoDir}`,
    dataDir: (dataDir: string | number | null | undefined) => `数据：${dataDir}`,
    project: (id: string | null) => `项目：${id ?? '（不知道项目 ID，只能看）'}`,
  },
  en: {
    usage: 'Usage: pnpm dev --repo <project dir> [--port <port>] [--base <path prefix>]',
    toolsHosted: 'Storyboard: agent tools are only offered when started by the console',
    portTaken: (port: string | number | null | undefined) =>
      `Storyboard: port ${port} is in use. Set PORT to change it`,
    url: (
      host: string | number | null | undefined,
      port: string | number | null | undefined,
      base: string | number | null | undefined,
      token: string | number | null | undefined,
    ) => `Storyboard: http://${host}:${port}${base}?token=${token}`,
    hosted: (port: string | number | null | undefined, base: string | number | null | undefined) =>
      `Storyboard: started by the console, port ${port}, prefix ${base}`,
    projectDir: (repoDir: string | number | null | undefined) => `Project directory: ${repoDir}`,
    dataDir: (dataDir: string | number | null | undefined) => `Data: ${dataDir}`,
    project: (id: string | null) => `Project: ${id ?? '(project ID unknown, read only)'}`,
  },
})
