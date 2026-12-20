import { bilingual } from '@dfs/contracts'

export const fileWritesCopy = bilingual({
  zh: {
    badPath: '路径无效：只能修改工程内的文件，不能修改链接或 .git、.dfs 中的文件',
    missing: '工程中未找到此文件',
    nameProblems: {
      empty: '文件名不能为空',
      chars: '文件名不能包含 / \\ : * ? " < > | 和控制字符',
      dot: '文件名不能以点开头',
      trailing: '文件名不能以点或空格结尾',
      reserved: '文件名为 Windows 保留名，需更换',
      long: '文件名不能超过 255 个字符',
    },
    sameName: '目录中已存在同名文件',
    unchanged: '文件名未变更',
    busy: (name: string) => `「${name}」正被其他程序占用，关闭占用程序后重试`,
    crossDevice: '文件与回收区不在同一磁盘，无法移入回收区',
    noBatch: '回收区中未找到该批次',
    running: '项目中有会话正在处理请求，本轮结束后可修改文件',
    undoing: '项目正在撤销更改，撤销完成后可修改文件',
    restoredName: (name: string, ext: string) => `${name} (恢复)${ext}`,
  },
  en: {
    badPath: 'Invalid path: only project files can be changed. Links and files in .git or .dfs are excluded',
    missing: 'File not found in the project',
    nameProblems: {
      empty: "The name can't be empty",
      chars: 'The name can\'t contain / \\ : * ? " < > | or control characters',
      dot: "The name can't start with a dot",
      trailing: "The name can't end with a dot or a space",
      reserved: 'Windows reserves this name. Choose another',
      long: 'File names cannot exceed 255 characters',
    },
    sameName: 'This folder already has a file with that name',
    unchanged: 'File name unchanged',
    busy: (name: string) => `"${name}" is in use by another program; close it and try again`,
    crossDevice: "The trash isn't on the same disk as this file, so it can't be moved there",
    noBatch: "That batch isn't in the trash",
    running: 'A turn is running in this project. Change files after it finishes',
    undoing: 'Undo in progress. Wait for it to finish before changing files',
    restoredName: (name: string, ext: string) => `${name} (restored)${ext}`,
  },
})
