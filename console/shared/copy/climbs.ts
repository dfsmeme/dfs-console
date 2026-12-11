import { bilingual } from '@dfs/contracts'

export const climbsCopy = bilingual({
  zh: {
    noCritical: '没有严重的问题',
    stalled: '连续两轮问题没有变少',
    outOfRounds: '用完轮数',
    ownerStopped: '负责人停止',
    failed: '失败',
    mainStyle: '主风格',
    commonRules: '通用规矩',
    owner: '负责人',
  },
  en: {
    noCritical: 'No critical issues',
    stalled: "Issues didn't decrease for two rounds in a row",
    outOfRounds: 'Out of rounds',
    ownerStopped: 'Stopped by owner',
    failed: 'Failed',
    mainStyle: 'Main style',
    commonRules: 'Common rules',
    owner: 'Owner',
  },
})
