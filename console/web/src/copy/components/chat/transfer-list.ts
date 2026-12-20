import { bilingual } from '@dfs/contracts'

export const transferListCopy = bilingual({
  zh: {
    listLabel: (count: number) => `素材传输（${count} 项）`,
    toMachine: (machine: string) => `传输至 ${machine}`,
    toProject: '添加到项目',
    done: '传输完成',
    stopped: '已停止',
    failed: '传输失败',
    failedWith: (reason: string) => `传输失败：${reason}`,
    stop: '停止',
    stopOf: (name: string) => `停止传输 ${name}`,
  },
  en: {
    listLabel: (count: number) => `Asset transfers (${count})`,
    toMachine: (machine: string) => `To ${machine}`,
    toProject: 'To project',
    done: 'Transfer complete',
    stopped: 'Stopped',
    failed: 'Transfer failed',
    failedWith: (reason: string) => `Transfer failed: ${reason}`,
    stop: 'Stop',
    stopOf: (name: string) => `Stop transferring ${name}`,
  },
})
