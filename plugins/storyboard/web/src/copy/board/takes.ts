import { bilingual } from '@dfs/contracts'

export const takesCopy = bilingual({
  zh: {
    noTakes: '暂无录音段',
    stopName: (code: string, line: number) => `${code} · 第 ${line} 句`,
    lineTake: (value: string | number | null | undefined, take: string | number | null | undefined) =>
      `第 ${value} 句的录音段 ${take}：`,
    takeOf: (stop: string | number | null | undefined) => `${stop}的录音段`,
    take: '录音段',
    listenBoard: '试听口播 · 整份',
    listenPanels: (codes: string) => `试听口播 · ${codes}`,
    panelLine: (code: string | null, line: number) => `${code === null ? '' : `${code} `}第 ${line} 句`,
    skipped: (names: string) => `${names}无录音段，已跳过`,
  },
  en: {
    noTakes: 'No take yet',
    stopName: (code: string, line: number) => `${code} · line ${line}`,
    lineTake: (value: string | number | null | undefined, take: string | number | null | undefined) =>
      `Take ${take} of line ${value}:`,
    takeOf: (stop: string | number | null | undefined) => `Take of ${stop}`,
    take: 'Take',
    listenBoard: 'Play voiceover · whole storyboard',
    listenPanels: (codes: string) => `Play voiceover · ${codes}`,
    panelLine: (code: string | null, line: number) => `${code === null ? '' : `${code} `}line ${line}`,
    skipped: (names: string) => `Skipped ${names}: no take available`,
  },
})
