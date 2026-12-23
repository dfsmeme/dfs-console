import { bilingual } from '@dfs/contracts'

export const storageCopy = bilingual({
  zh: {
    moving: '正在更换存储目录，完成后自动继续',
    write: '写入素材',
    io: '存储读写失败，请检查存储连接后重试。',
    occupied: '目标位置已有其他文件，请核对并移开后重试。',
    unsupported: '当前文件系统无法安全写入副本。请检查存储目录或更换存储后重试。',
    copySpace: (size: string) => `本机复制文件还需 ${size} 可用空间，请检查存储后重试。`,
    upload: '上传',
    import: '导入',
    render: '成片存入素材库',
    made: '生成的视频存入素材库',
    collect: '加入素材库',
  },
  en: {
    moving: "The storage folder is being changed. This continues automatically when it's done",
    write: 'Writing assets',
    io: 'Storage read or write failed. Check the storage connection and retry.',
    occupied: 'A different file is in the way. Check it and move it aside before retrying.',
    unsupported: 'This file system cannot safely store the copy. Check or change the storage folder and retry.',
    copySpace: (size: string) => `Copying the file requires ${size} of free space. Check storage and retry.`,
    upload: 'Upload',
    import: 'Import',
    render: 'Saving a render to the library',
    made: 'Saving a generated video to the library',
    collect: 'Adding to the asset library',
  },
})
