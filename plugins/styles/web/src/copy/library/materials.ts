import { bilingual } from '@dfs/contracts'

export const materialsCopy = bilingual({
  zh: {
    loading: '正在读取…',
    loadFailed: '读取失败',
    firstTwoMb: '只显示开头 2 MB',
    comma: '，',
    backTo: (name: string | number | null | undefined) => `返回${name}目录`,
    openFile: '打开原文件',
    sourceFailed: (name: string | number | null | undefined) => `${name}读取失败`,
    none: '没有',
    folderOf: (name: string | number | null | undefined) => `${name}目录`,
  },
  en: {
    loading: 'Loading…',
    loadFailed: "Couldn't load",
    firstTwoMb: 'Only the first 2 MB are shown',
    comma: ', ',
    backTo: (name: string | number | null | undefined) => `Back to ${name}`,
    openFile: 'Open file',
    sourceFailed: (name: string | number | null | undefined) => `Couldn't load ${name}`,
    none: 'None',
    folderOf: (name: string | number | null | undefined) => `${name}`,
  },
})
