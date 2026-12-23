import { bilingual } from '@dfs/contracts'

export const rendersCopy = bilingual({
  zh: {
    needAbsolute: '成片路径需为绝对路径',
    notFile: (file: string | number | null | undefined) => `${file} 不是文件`,
    missing: (file: string | number | null | undefined) => `成片不存在：${file}`,
    madeMissing: (file: string) => `生成的视频不存在：${file}`,
    readBackFailed: '存入后读取素材失败',
    diskFull: (root: string | number | null | undefined) => `素材库的存储目录 ${root} 所在磁盘已满`,
    goneWhileReading: (file: string | number | null | undefined) => `读取成片时文件已不存在：${file}`,
    saveFailed: (error: string | number | null | undefined) => `存入素材库失败：${error}`,
  },
  en: {
    needAbsolute: 'The render path must be absolute',
    notFile: (file: string | number | null | undefined) => `${file} isn't a file`,
    missing: (file: string | number | null | undefined) => `Render not found: ${file}`,
    madeMissing: (file: string) => `Generated video not found: ${file}`,
    readBackFailed: "Couldn't read the asset after saving it",
    diskFull: (root: string | number | null | undefined) => `The disk with the asset storage folder ${root} is full`,
    goneWhileReading: (file: string | number | null | undefined) =>
      `The file disappeared while reading the render: ${file}`,
    saveFailed: (error: string | number | null | undefined) => `Couldn't save to the asset library: ${error}`,
  },
})
