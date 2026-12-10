import { bilingual } from '@dfs/contracts'

export const soloCopy = bilingual({
  zh: {
    holdAt: (span: string | number | null | undefined, hold: string | number | null | undefined) =>
      `${span}，定格 ${hold}`,
    holdAfter: (span: string | number | null | undefined, hold: string | number | null | undefined) =>
      `${span}，之后定格 ${hold}`,
    range: (from: string | number | null | undefined, to: string | number | null | undefined) => `${from} – ${to} 秒`,
    lastFrame: (from: string | number | null | undefined) => `文件最后一帧（第 ${from} 秒）`,
    holdSecond: (from: string | number | null | undefined) => `第 ${from} 秒（定格）`,
    usedIn: (fps: string | number | null | undefined) => `片中使用 ${fps}`,
    lastFrameAt: (from: string | number | null | undefined) => `文件最后一帧 ${from}`,
  },
  en: {
    holdAt: (span: string | number | null | undefined, hold: string | number | null | undefined) =>
      `${span}, hold ${hold}`,
    holdAfter: (span: string | number | null | undefined, hold: string | number | null | undefined) =>
      `${span}, then hold ${hold}`,
    range: (from: string | number | null | undefined, to: string | number | null | undefined) => `${from} – ${to}s`,
    lastFrame: (from: string | number | null | undefined) => `Last frame of the file (at ${from}s)`,
    holdSecond: (from: string | number | null | undefined) => `At ${from}s (hold)`,
    usedIn: (fps: string | number | null | undefined) => `Used in the video ${fps}`,
    lastFrameAt: (from: string | number | null | undefined) => `Last frame of the file ${from}`,
  },
})
