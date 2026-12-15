import { bilingual } from '@dfs/contracts'

export const targetsCopy = bilingual({
  zh: {
    noCompositions: '项目里没有登记任何合成',
    noComposition: (requested: string | number | null | undefined, value: string | number | null | undefined) =>
      `没有合成 ${requested}，现有的合成：${value}`,
    frame: (frame: string | number | null | undefined) => `帧 ${frame}`,
    second: (seconds: string | number | null | undefined) => `第 ${seconds} 秒`,
    badFrame: '帧号要是不小于 0 的整数',
    frameOut: (frame: string | number | null | undefined, last: string | number | null | undefined) =>
      `帧 ${frame} 超出合成范围（0–${last}）`,
    badSeconds: '秒数要是不小于 0 的数',
    secondsOut: (
      seconds: string | number | null | undefined,
      total: string | number | null | undefined,
      last: string | number | null | undefined,
    ) => `第 ${seconds} 秒超出合成时长（共 ${total} 秒，最后一帧是 ${last}）`,
  },
  en: {
    noCompositions: 'No compositions are registered in the project',
    noComposition: (requested: string | number | null | undefined, value: string | number | null | undefined) =>
      `No composition ${requested}. Available: ${value}`,
    frame: (frame: string | number | null | undefined) => `frame ${frame}`,
    second: (seconds: string | number | null | undefined) => `second ${seconds}`,
    badFrame: 'The frame number must be an integer ≥ 0',
    frameOut: (frame: string | number | null | undefined, last: string | number | null | undefined) =>
      `Frame ${frame} is outside the composition (0–${last})`,
    badSeconds: 'Seconds must be a number ≥ 0',
    secondsOut: (
      seconds: string | number | null | undefined,
      total: string | number | null | undefined,
      last: string | number | null | undefined,
    ) => `Second ${seconds} is beyond the composition (${total}s, last frame ${last})`,
  },
})
