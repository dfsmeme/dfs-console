import { bilingual } from '@dfs/contracts'

export const examplesCopy = bilingual({
  zh: {
    processing: '正在处理示例',
    viewLarge: '查看大图',
    remove: '删除',
    negative: '反例',
    removeExample: (name: string | number | null | undefined) => `删除示例 ${name}`,
    caption: '说明',
    section: '挂在用法的哪一节',
    inSection: (sectionName: string | number | null | undefined) => `挂在「${sectionName}」`,
    noSection: '不挂在用法上',
    examples: '示例',
    add: '添加示例',
    uploading: '正在上传',
    none: '没有示例',
  },
  en: {
    processing: 'Processing example',
    viewLarge: 'View larger',
    remove: 'Delete',
    negative: 'Counterexample',
    removeExample: (name: string | number | null | undefined) => `Delete example ${name}`,
    caption: 'Caption',
    section: 'Which usage section it belongs to',
    inSection: (sectionName: string | number | null | undefined) => `Under "${sectionName}"`,
    noSection: 'Not under a usage section',
    examples: 'Examples',
    add: 'Add example',
    uploading: 'Uploading',
    none: 'No examples',
  },
})
