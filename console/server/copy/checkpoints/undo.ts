import { bilingual } from '@dfs/contracts'

export const undoCopy = bilingual({
  zh: {
    changedAgain: '本轮修改的位置之后又被修改',
    lineDeleted: '本轮修改的行之后被删除',
    fileDeleted: '本轮修改的文件之后被删除',
    fileReappeared: '本轮删除的文件之后又出现同名文件',
    newFileChanged: '本轮新建的文件之后又被修改',
    binaryChanged: '本轮修改的文件（二进制或链接）之后又被修改',
    outsideProject: (path: string | number | null | undefined) => `${path} 不在工程目录中，未撤销`,
    nowDir: (path: string | number | null | undefined) => `${path} 现在是目录，未撤销`,
  },
  en: {
    changedAgain: 'A place this turn changed was changed again later',
    lineDeleted: 'A line this turn changed was deleted later',
    fileDeleted: 'A file this turn changed was deleted later',
    fileReappeared: 'A file this turn deleted has a new file with the same name',
    newFileChanged: 'A file this turn created was changed again later',
    binaryChanged: 'A file this turn changed (binary or link) was changed again later',
    outsideProject: (path: string | number | null | undefined) => `${path} is not in the project folder, not undone`,
    nowDir: (path: string | number | null | undefined) => `${path} is now a folder, not undone`,
  },
})
