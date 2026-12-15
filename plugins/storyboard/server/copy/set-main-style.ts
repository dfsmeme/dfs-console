import { bilingual } from '@dfs/contracts'

export const setMainStyleCopy = bilingual({
  zh: {
    label: '更换主风格（整份）',
    changed: '分镜表刚在别处改过',
    deleted: '这条风格已删除',
    brand: '品牌风格不能当主风格',
    curating: '这条风格还在整理',
    needChange: '要给 main、freedom 和 version',
  },
  en: {
    label: 'Change main style (whole storyboard)',
    changed: 'The storyboard was just changed elsewhere',
    deleted: 'This style was deleted',
    brand: "A brand style can't be the main style",
    curating: 'This style is still being curated',
    needChange: 'main, freedom and version are required',
  },
})
