import { bilingual } from '@dfs/contracts'

export const downloaderCopy = bilingual({
  zh: {
    overLimit: '当前合成的素材超出本地缓存上限，超出部分从网络读取',
    noSpace: '浏览器存储空间不足，部分素材从网络读取',
  },
  en: {
    overLimit: 'Assets in this composition exceed the local cache limit. The rest load from the network',
    noSpace: 'Browser storage is full. Some assets load from the network',
  },
})
