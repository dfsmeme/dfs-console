import { bilingual } from '@dfs/contracts'

export const filesRoutesCopy = bilingual({
  zh: {
    notFound: '工程中未找到此文件',
    badPath: '路径无效：需使用工程内的相对路径',
    cantOpen: '浏览器无法打开这种文件，可以下载',
  },
  en: {
    notFound: 'File not found in the project',
    badPath: 'Invalid path: use a path relative to the project',
    cantOpen: "The browser can't open this kind of file; download it instead",
  },
})
