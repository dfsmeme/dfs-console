import { bilingual } from '@dfs/contracts'

export const appCopy = bilingual({
  zh: {
    projectMissing: '找不到这个项目',
    badRequest: '请求内容不完整',
    noSources: '还没有启用信息源',
    badUrl: '请填写 http 或 https 地址',
    sourceTaken: '这个信息源已添加',
    sourceMissing: '预置的信息源只能停用',
    supplementEmpty: '请填写文字、链接，或选择素材',
    otherProject: '只能读取自己项目的选题简报',
    deletes: (outlines: number, materials: number) => `选题、${outlines} 份大纲和 ${materials} 条资料`,
  },
  en: {
    projectMissing: "Can't find this project",
    badRequest: 'The request is incomplete',
    noSources: 'No source is enabled yet',
    badUrl: 'Enter an http or https address',
    sourceTaken: 'This source has already been added',
    sourceMissing: 'Preset sources can only be turned off',
    supplementEmpty: 'Enter text or a link, or choose assets',
    otherProject: 'Only the topic brief of your own project can be read',
    deletes: (outlines: number, materials: number) => `The topic, ${outlines} outlines and ${materials} materials`,
  },
})
