import { bilingual } from '@dfs/contracts'

export const rhythmCopy = bilingual({
  zh: {
    label: '这一分钟的镜头',
    seat: (code: string, at: number, total: number) => `${code} 第 ${at}/${total} 个`,
    first: '全片第一个',
    sameLine: '接用同一句',
    linked: (names: string) => `接力：${names}`,
    unrelayed: '断开',
    open: '没盖住',
    count: (n: number) => `${n} 个镜头`,
    average: (seconds: number, mark: string) => `平均 ${mark}${seconds} 秒`,
    seconds: (seconds: number, mark: string) => `${mark}${seconds} 秒`,
    same: (n: number) => `同素材 ${n} 个`,
    nextSame: '到下一个用同样素材的镜头',
  },
  en: {
    label: 'Shots in this minute',
    seat: (code: string, at: number, total: number) => `${code} ${at} of ${total}`,
    first: 'First shot',
    sameLine: 'Same line continues',
    linked: (names: string) => `Relay: ${names}`,
    unrelayed: 'Broken',
    open: 'Uncovered',
    count: (n: number) => (n === 1 ? '1 shot' : `${n} shots`),
    average: (seconds: number, mark: string) => `avg ${mark}${seconds} s`,
    seconds: (seconds: number, mark: string) => `${mark}${seconds} s`,
    same: (n: number) => `Same media ${n}`,
    nextSame: 'Go to the next shot with the same media',
  },
})
