import { bilingual } from '@dfs/contracts'

export const formatCopy = bilingual({
  zh: {
    justNow: '刚刚',
    nowShort: '刚刚',
    minutesAgo: (MINUTE: number) => `${MINUTE} 分钟前`,
    hoursAgo: (HOUR: number) => `${HOUR} 小时前`,
    daysAgo: (DAY: number) => `${DAY} 天前`,
    minutesShort: (minutes: number) => `${minutes} 分`,
    hoursShort: (hours: number) => `${hours} 小时`,
    daysShort: (days: number) => `${days} 天`,
    tomorrowAt: (time: string) => `明天 ${time}`,
  },
  en: {
    justNow: 'Just now',
    nowShort: 'now',
    minutesAgo: (minutes: number) => `${minutes} min ago`,
    hoursAgo: (hours: number) => `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`,
    daysAgo: (days: number) => `${days} ${days === 1 ? 'day' : 'days'} ago`,
    minutesShort: (minutes: number) => `${minutes}m`,
    hoursShort: (hours: number) => `${hours}h`,
    daysShort: (days: number) => `${days}d`,
    tomorrowAt: (time: string) => `tomorrow ${time}`,
  },
})
