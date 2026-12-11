import { bilingual } from '@dfs/contracts'

export const projectTextCopy = bilingual({
  zh: {
    removedProject: '已移除的项目',
    unknownProject: '某个项目',
    unknownHint: '项目名读取失败',
    fromFolder: '从目录导入',
    directUpload: '直接上传到素材库',
  },
  en: {
    removedProject: 'Removed project',
    unknownProject: 'A project',
    unknownHint: "Couldn't read the project name",
    fromFolder: 'Imported from a folder',
    directUpload: 'Uploaded directly to the asset library',
  },
})
