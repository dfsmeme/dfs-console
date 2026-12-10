import { bilingual } from '@dfs/contracts'

export const storageCopy = bilingual({
  zh: {
    pausing: '正在暂停插件写入',
    moving: '正在迁移',
    verifying: '正在校验复制的文件',
    done: '迁移成功',
    failed: '迁移失败',
    copying: '正在复制到新目录',
  },
  en: {
    pausing: 'Pausing plugin writes',
    moving: 'Moving',
    verifying: 'Verifying copied files',
    done: 'Move complete',
    failed: 'Move failed',
    copying: 'Copying to the new folder',
  },
})
