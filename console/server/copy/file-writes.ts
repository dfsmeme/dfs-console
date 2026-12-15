import { bilingual } from '@dfs/contracts'

export const fileWritesCopy = bilingual({
  zh: {
    badPath: '路径不对：只能改工程里的文件，不能是链接、.git 或 .dfs 里的',
    missing: '工程中未找到此文件',
    nameProblems: {
      empty: '名字不能为空',
      chars: '名字里不能有 / \\ : * ? " < > | 和控制字符',
      dot: '名字不能以点开头',
      trailing: '名字不能以点或空格结尾',
      reserved: '这是 Windows 的保留名，换一个',
      long: '名字太长，最多 255 个字',
    },
    sameName: '这个目录里已经有同名的文件',
    unchanged: '名字没变',
    busy: (name: string) => `「${name}」正被别的程序占用，关掉它再试`,
    crossDevice: '回收区和这个文件不在同一块盘上，不能移进回收区',
    noBatch: '回收区里没有这一批',
    running: '这个项目有一轮正在进行，等它结束再改文件',
    undoing: '这个项目正在撤销，等撤销完再改文件',
    restoredName: (name: string, ext: string) => `${name} (恢复)${ext}`,
  },
  en: {
    badPath: 'Invalid path: only files in the project, not links or anything in .git or .dfs',
    missing: 'File not found in the project',
    nameProblems: {
      empty: "The name can't be empty",
      chars: 'The name can\'t contain / \\ : * ? " < > | or control characters',
      dot: "The name can't start with a dot",
      trailing: "The name can't end with a dot or a space",
      reserved: 'That name is reserved on Windows; pick another',
      long: 'The name is too long; 255 characters at most',
    },
    sameName: 'This folder already has a file with that name',
    unchanged: "The name didn't change",
    busy: (name: string) => `"${name}" is in use by another program; close it and try again`,
    crossDevice: "The trash isn't on the same disk as this file, so it can't be moved there",
    noBatch: "That batch isn't in the trash",
    running: 'A turn is running in this project. Change files after it finishes',
    undoing: 'This project is undoing a turn. Change files after it finishes',
    restoredName: (name: string, ext: string) => `${name} (restored)${ext}`,
  },
})
