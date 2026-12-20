import { bilingual } from '@dfs/contracts'

export const setMainStyleCopy = bilingual({
  zh: {
    label: '更换主风格（整份）',
    changed: '分镜表已在其他位置更改',
    deleted: '这条风格已删除',
    brand: '品牌风格不能设为主风格',
    curating: '风格整理中，完成后可设为主风格',
    needChange: '要给 main、freedom 和 version',
  },
  en: {
    label: 'Change main style (whole storyboard)',
    changed: 'The storyboard changed elsewhere',
    deleted: 'This style was deleted',
    brand: "A brand style can't be the main style",
    curating: 'Wait for curation to finish before setting the main style',
    needChange: 'main, freedom and version are required',
  },
})
