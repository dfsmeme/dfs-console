import { bilingual } from '@dfs/contracts'

export const takeButtonCopy = bilingual({
  zh: {
    playTake: (name: string | number | null | undefined, take: string | number | null | undefined) =>
      `播放${name}的录音段 ${take}`,
    take: (take: string | number | null | undefined) => `录音段 ${take}`,
    secondsUnit: '秒',
    listen: '试听口播',
  },
  en: {
    playTake: (name: string | number | null | undefined, take: string | number | null | undefined) =>
      `Play ${name} take ${take}`,
    take: (take: string | number | null | undefined) => `Take ${take}`,
    secondsUnit: 's',
    listen: 'Play voiceover',
  },
})
