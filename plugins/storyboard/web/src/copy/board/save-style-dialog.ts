import { bilingual } from '@dfs/contracts'

export const saveStyleCopy = bilingual({
  zh: {
    saved: '已保存到风格库',
    title: '保存为风格',
    name: '名字',
    look: '长相',
    cover: '封面',
    none: '无',
    coverShot: (number: string | number | null | undefined) => `封面：镜头 ${number}`,
    saveFailed: '保存失败',
    cancel: '取消',
    save: '保存到风格库',
  },
  en: {
    saved: 'Saved to the style library',
    title: 'Save as style',
    name: 'Name',
    look: 'Look',
    cover: 'Cover',
    none: 'None',
    coverShot: (number: string | number | null | undefined) => `Cover: shot ${number}`,
    saveFailed: "Couldn't save",
    cancel: 'Cancel',
    save: 'Save to style library',
  },
})
