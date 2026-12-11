import { bilingual } from '@dfs/contracts'

export const storageCopy = bilingual({
  zh: {
    pausing: '正在让插件停下读写',
    waiting: '在等插件做完手上的事',
    moving: '正在挪过去',
    verifying: '正在核对拷过去的文件',
    done: '搬完了',
    failed: '没搬成',
    cancelled: '没搬，设置没变',
    copying: '正在拷到新目录',
  },
  en: {
    pausing: 'Pausing plugin reads and writes',
    waiting: 'Waiting for plugins to finish',
    moving: 'Moving',
    verifying: 'Verifying copied files',
    done: 'Moved',
    failed: "Couldn't move",
    cancelled: 'Not moved; settings unchanged',
    copying: 'Copying to the new folder',
  },
})
