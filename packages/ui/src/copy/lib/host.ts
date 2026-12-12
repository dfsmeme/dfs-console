import { bilingual } from '@dfs/contracts'

export const hostCopy = bilingual({
  zh: {
    needConsole: (noun: string | number | null | undefined) => `需在工作台中打开${noun}`,
    silent: '工作台无响应',
  },
  en: {
    needConsole: (noun: string | number | null | undefined) => `Open the ${noun} in the console`,
    silent: "The console isn't responding",
  },
})
