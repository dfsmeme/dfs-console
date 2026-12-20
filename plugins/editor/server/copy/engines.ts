import { bilingual } from '@dfs/contracts'

export const enginesCopy = bilingual({
  zh: {
    stale: '当前工程或目标目录已变化，需重新打开选择窗口',
    busy: '正在出片、安装依赖或写入项目，稍后重试',
    readOnly: '无法写入项目文件，需检查目录和文件权限',
    occupied: '目录名已被占用，需更换目录名',
    invalid: '需使用项目内的实际目录。新建时只填写一个目录名',
    wrong: '目录与所选引擎不符，需检查工程入口',
    missing: (items: string) => `目标工程缺少依赖，请安装后重试：${items}`,
    invalidEntry: '工程入口未就绪，需检查根合成和画幅',
  },
  en: {
    stale: 'The current project or destination has changed. Reopen the picker',
    busy: 'A render, install or project write is in progress. Try again later',
    readOnly: 'Cannot write the project file. Check folder and file permissions',
    occupied: 'Folder name already in use. Choose another name',
    invalid: 'Use a real folder inside the project. For a new folder, enter a single name',
    wrong: 'The folder does not match the selected engine. Check its entry point',
    missing: (items: string) => `Install the missing dependencies and retry: ${items}`,
    invalidEntry: 'The entry point is not ready. Check the root composition and frame size',
  },
})
