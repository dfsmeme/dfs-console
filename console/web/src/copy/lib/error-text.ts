import { bilingual } from '@dfs/contracts'

export const errorTextCopy = bilingual({
  zh: {
    turnFailed: '本轮失败',
    failedWith: (TURN_FAILED: string | number | null | undefined, first: string | number | null | undefined) =>
      `${TURN_FAILED}：${first}`,
    failedResend: (TURN_FAILED: string | number | null | undefined) => `${TURN_FAILED}，请重新发送`,
  },
  en: {
    turnFailed: 'This turn failed',
    failedWith: (TURN_FAILED: string | number | null | undefined, first: string | number | null | undefined) =>
      `${TURN_FAILED}: ${first}`,
    failedResend: (TURN_FAILED: string | number | null | undefined) => `${TURN_FAILED}. Send it again`,
  },
})
