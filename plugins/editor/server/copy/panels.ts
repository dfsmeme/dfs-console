import { bilingual } from '@dfs/contracts'

export const panelsCopy = bilingual({
  zh: {
    noBoard: '无法连接分镜，标尺仅显示代码中的名称',
    noProjectId: '工程目录中没有项目 ID（.dfs/project.json），无法读取分镜',
    badFormat: '分镜返回的格式错误',
    failed: (message: string | number | null | undefined) => `分镜读取失败：${message}`,
    shotsBadFormat: '镜头表返回的格式错误',
    shotsFailed: (message: string | number | null | undefined) => `镜头表读取失败：${message}`,
  },
  en: {
    noBoard: "Can't connect to the storyboard. The ruler shows only names from the code",
    noProjectId: "No project ID in the project directory (.dfs/project.json), so the storyboard can't be read",
    badFormat: 'The storyboard returned an invalid format',
    failed: (message: string | number | null | undefined) => `Couldn't read the storyboard: ${message}`,
    shotsBadFormat: 'The shot list returned an invalid format',
    shotsFailed: (message: string | number | null | undefined) => `Couldn't read the shot list: ${message}`,
  },
})
