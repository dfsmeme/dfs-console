import { bilingual } from '@dfs/contracts'

export const sidePartsCopy = bilingual({
  zh: {
    prevVersion: '上一版本',
    nextVersion: '下一版本',
    restore: '恢复此版本',
    editNote: '修改意见',
    fill: '填入对话',
    save: '暂存',
    versionOf: (at: number, total: number) => `第 ${at} / ${total} 版`,
    owner: '负责人',
    agent: '助手',
  },
  en: {
    prevVersion: 'Previous version',
    nextVersion: 'Next version',
    restore: 'Restore this version',
    editNote: 'Edit note',
    fill: 'Add to chat',
    save: 'Save for later',
    versionOf: (at: number, total: number) => `Version ${at} / ${total}`,
    owner: 'Owner',
    agent: 'Agent',
  },
})
