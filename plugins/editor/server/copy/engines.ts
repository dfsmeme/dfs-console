import { bilingual } from '@dfs/contracts'

export const enginesCopy = bilingual({
  zh: {
    stale: '当前工程或目标目录已变化，请重新打开选择窗口。',
    busy: '正在出片、安装依赖或写入项目，请稍后重试。',
    readOnly: '项目文件不可写，请检查目录和文件权限。',
    occupied: '目录名已被占用，请另取一个名字。',
    invalid: '请使用项目内的实际目录。新建时只填一个目录名。',
    wrong: '目录与所选引擎不符，请检查工程入口。',
    missing: (items: string) => `目标工程缺少依赖，请安装后重试：${items}`,
    invalidEntry: '工程入口未就绪，请检查根合成和画幅。',
  },
  en: {
    stale: 'The current project or destination has changed. Reopen the picker.',
    busy: 'A render, install or project write is in progress. Try again later.',
    readOnly: 'Cannot write the project file. Check folder and file permissions.',
    occupied: 'This name is taken. Choose another name.',
    invalid: 'Use a real folder inside the project. For a new folder, enter a single name.',
    wrong: 'The folder does not match the selected engine. Check its entry point.',
    missing: (items: string) => `Install the missing dependencies and retry: ${items}`,
    invalidEntry: 'The entry point is not ready. Check the root composition and frame size.',
  },
})
