import { bilingual } from '@dfs/contracts'

export const jumpCopy = bilingual({
  zh: {
    cantOpenCode: (path: string | number | null | undefined) =>
      `剪辑无法打开代码文件 ${path}：剪辑仅定位片中的视频、音频和图片，代码请在对话中交给助手`,
    andMore: (unknownCount: string | number | null | undefined) => ` 等 ${unknownCount} 个`,
    badParams: (value: string | number | null | undefined, more: string | number | null | undefined) =>
      `无法识别定位参数 ${value}${more}：剪辑仅支持 file（工程内文件路径）、use（时间线片段）和 shot（分镜镜头 ID）`,
    noFile: '定位参数缺少 file：无法确定要查找的文件',
    notFound: (file: string | number | null | undefined) => `未找到 ${file}：工程中不存在此文件，可能已删除或重命名`,
    unused: (file: string | number | null | undefined) => `时间线上没有使用 ${file} 的片段：代码中尚未引用此文件`,
  },
  en: {
    cantOpenCode: (path: string | number | null | undefined) =>
      `Editor can't open code file ${path}: Editor only locates videos, audio and images in the video. Ask the agent to edit code in a chat`,
    andMore: (unknownCount: string | number | null | undefined) => ` and ${unknownCount} more`,
    badParams: (value: string | number | null | undefined, more: string | number | null | undefined) =>
      `Unrecognized locate parameters ${value}${more}: Editor supports only file (path in the project), use (timeline clip) and shot (storyboard shot ID)`,
    noFile: "The locate parameters are missing file, so the file can't be found",
    notFound: (file: string | number | null | undefined) =>
      `${file} not found: the file isn't in the project. It may have been deleted or renamed`,
    unused: (file: string | number | null | undefined) =>
      `No clip on the timeline uses ${file}: the code doesn't reference this file yet`,
  },
})
