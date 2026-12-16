import { bilingual } from '@dfs/contracts'

export const pairCopy = bilingual({
  zh: {
    moved: (moved: string | number | null | undefined) => `挪到新目录：${moved}`,
    header: '新的配对链接，10 分钟内有效，只能用一次：',
    noControl: (message: string | number | null | undefined) =>
      `工作台在跑，但问它要配对链接没成功（${message}）。重启工作台后再试`,
  },
  en: {
    moved: (moved: string | number | null | undefined) => `Moved to a new folder: ${moved}`,
    header: 'New pairing link, valid for 10 minutes and usable once:',
    noControl: (message: string | number | null | undefined) =>
      `The console is running, but asking it for a pairing link failed (${message}). Restart the console and try again`,
  },
})
