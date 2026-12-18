import { bilingual } from '@dfs/contracts'

export const transferListCopy = bilingual({
  zh: {
    listLabel: (count: number) => `正在传的 ${count} 个素材`,
    toMachine: (machine: string) => `传到 ${machine}`,
    toProject: '加进项目',
    done: '传完了',
    stopped: '已停',
    failed: '没传成',
    failedWith: (reason: string) => `没传成：${reason}`,
    stop: '停止',
    stopOf: (name: string) => `停止传 ${name}`,
  },
  en: {
    listLabel: (count: number) => `${count} ${count === 1 ? 'asset' : 'assets'} being transferred`,
    toMachine: (machine: string) => `To ${machine}`,
    toProject: 'Adding to project',
    done: 'Done',
    stopped: 'Stopped',
    failed: 'Failed',
    failedWith: (reason: string) => `Failed: ${reason}`,
    stop: 'Stop',
    stopOf: (name: string) => `Stop transferring ${name}`,
  },
})
