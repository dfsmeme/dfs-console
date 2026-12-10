import { bilingual } from '@dfs/contracts'

export const effectsRoutesCopy = bilingual({
  zh: {
    noFile: '没有这个文件',
    notText: '不是文本文件',
    needVersion: '要给 version',
    needToVersion: '要给 to 和 version',
    noVersion: '没有这一版',
    needFileName: '要给文件名',
    originalTooLarge: (_000_000: string | number | null | undefined) => `原件最大 ${_000_000} MB`,
    needThread: '要给 threadId、title、link',
  },
  en: {
    noFile: 'No such file',
    notText: 'Not a text file',
    needVersion: 'Send version',
    needToVersion: 'Send to and version',
    noVersion: 'No such version',
    needFileName: 'Send a file name',
    originalTooLarge: (_000_000: string | number | null | undefined) => `Originals can be up to ${_000_000} MB`,
    needThread: 'Send threadId, title and link',
  },
})
