import { bilingual } from '@dfs/contracts'

export const storageCopy = bilingual({
  zh: {
    pausing: '正在暂停插件读写…',
    waiting: '正在等待插件完成任务…',
    moving: '正在移动文件…',
    verifying: '正在校验已复制的文件…',
    done: '迁移完成',
    failed: '迁移失败',
    cancelled: '迁移已取消，设置未更改',
    copying: '正在复制到新目录…',
  },
  en: {
    pausing: 'Pausing plugin reads and writes…',
    waiting: 'Waiting for plugin tasks to finish…',
    moving: 'Moving files…',
    verifying: 'Verifying copied files…',
    done: 'Move complete',
    failed: 'Move failed',
    cancelled: 'Move cancelled. Settings unchanged',
    copying: 'Copying to the new folder…',
  },
})
