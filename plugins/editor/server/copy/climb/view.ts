import { bilingual } from '@dfs/contracts'

export const climbViewCopy = bilingual({
  zh: {
    needConsole: '在工作台中打开剪辑后可看爬坡',
    remotionStills: 'Remotion 项目只能对比截帧',
    needSession: '只有工作台转发的、带着登录的请求能播放',
    consoleBad: (status: string | number | null | undefined) => `工作台响应异常（状态 ${status}）`,
    noImage: '没有这张图',
    noRound: '没有这一轮',
  },
  en: {
    needConsole: 'Open Editor in the console to view climbs',
    remotionStills: 'Remotion projects can only compare frame grabs',
    needSession: 'Only requests forwarded by the console with a session can play',
    consoleBad: (status: string | number | null | undefined) => `The console responded unexpectedly (status ${status})`,
    noImage: 'Image not found',
    noRound: 'Round not found',
  },
})
