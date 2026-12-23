import { bilingual } from '@dfs/contracts'

export const mainCopy = bilingual({
  zh: {
    usage: '用法：pnpm dev --port <端口> [--base <路径前缀>]',
    toolsHostedOnly: '选题：给助手的工具只在由工作台启动时提供',
    portInUse: (port: number) => `选题：端口 ${port} 已被占用，用 PORT 换一个`,
    url: (address: string) => `选题：${address}`,
    hosted: (port: number, base: string) => `选题：由工作台启动，端口 ${port}，前缀 ${base}`,
    dataDir: (dir: string) => `数据：${dir}`,
  },
  en: {
    usage: 'Usage: pnpm dev --port <port> [--base <path prefix>]',
    toolsHostedOnly: 'Topics: agent tools are only provided when started by the console',
    portInUse: (port: number) => `Topics: port ${port} is in use. Set PORT to another one`,
    url: (address: string) => `Topics: ${address}`,
    hosted: (port: number, base: string) => `Topics: started by the console, port ${port}, prefix ${base}`,
    dataDir: (dir: string) => `Data: ${dir}`,
  },
})
