import { bilingual } from '@dfs/contracts'

export const timelineRowsCopy = bilingual({
  zh: {
    underSecond: '不足 1 秒',
    seconds: (totalSeconds: string | number | null | undefined) => `${totalSeconds} 秒`,
    minSec: (totalMinutes: string | number | null | undefined, seconds: string | number | null | undefined) =>
      `${totalMinutes} 分 ${seconds} 秒`,
    minutes: (totalMinutes: string | number | null | undefined) => `${totalMinutes} 分钟`,
    hourMin: (hours: string | number | null | undefined, minutes: string | number | null | undefined) =>
      `${hours} 小时 ${minutes} 分`,
    hours: (hours: string | number | null | undefined) => `${hours} 小时`,
    stoppedKept: '已完成的步骤保留',
    stopped: (value: string, STOPPED_KEPT: string) => `已停止${value}，${STOPPED_KEPT}`,
    took: (duration: string | number | null | undefined) => `用时 ${duration}`,
    workLog: '工作记录',
  },
  en: {
    underSecond: 'Less than 1 s',
    seconds: (totalSeconds: string | number | null | undefined) => `${totalSeconds} s`,
    minSec: (totalMinutes: string | number | null | undefined, seconds: string | number | null | undefined) =>
      `${totalMinutes} min ${seconds} s`,
    minutes: (totalMinutes: string | number | null | undefined) => `${totalMinutes} min`,
    hourMin: (hours: string | number | null | undefined, minutes: string | number | null | undefined) =>
      `${hours} h ${minutes} min`,
    hours: (hours: string | number | null | undefined) => `${hours} h`,
    stoppedKept: 'finished steps were kept',
    stopped: (value: string, STOPPED_KEPT: string) => `Stopped${value}, ${STOPPED_KEPT}`,
    took: (duration: string | number | null | undefined) => `Took ${duration}`,
    workLog: 'Work log',
  },
})
