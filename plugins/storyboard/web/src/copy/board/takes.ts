import { bilingual } from '@dfs/contracts'

export const takesCopy = bilingual({
  zh: {
    noTakes: '还没有录音段',
    stopName: (value: string | number | null | undefined, value2: string | number | null | undefined) =>
      `第 ${value} 条 · 第 ${value2} 句`,
    lineTake: (value: string | number | null | undefined, take: string | number | null | undefined) =>
      `第 ${value} 句的录音段 ${take}：`,
    takeOf: (stop: string | number | null | undefined) => `${stop}的录音段`,
    take: '录音段',
    listenBoard: '试听口播 · 整份',
    listenPanels: (value: string | number | null | undefined) => `试听口播 · 第 ${value} 条`,
    panelLine: (panel: number | null, line: number) => `${panel === null ? '' : `第 ${panel} 条`}第 ${line} 句`,
    skipped: (names: string) => `${names}还没有录音段，跳过`,
  },
  en: {
    noTakes: 'No take yet',
    stopName: (value: string | number | null | undefined, value2: string | number | null | undefined) =>
      `Panel ${value} · line ${value2}`,
    lineTake: (value: string | number | null | undefined, take: string | number | null | undefined) =>
      `Take ${take} of line ${value}:`,
    takeOf: (stop: string | number | null | undefined) => `Take of ${stop}`,
    take: 'Take',
    listenBoard: 'Play voiceover · whole storyboard',
    listenPanels: (value: string | number | null | undefined) => `Play voiceover · panel ${value}`,
    panelLine: (panel: number | null, line: number) => `${panel === null ? '' : `Panel ${panel} `}line ${line}`,
    skipped: (names: string) => `${names}: no take yet, skipped`,
  },
})
