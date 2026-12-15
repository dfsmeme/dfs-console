import { bilingual } from '@dfs/contracts'

export const enginesCopy = bilingual({
  zh: {
    hasProject: (dir: string | number | null | undefined, PROJECT_FILE: string | number | null | undefined) =>
      `项目已有项目目录 ${dir}，要换请改 ${PROJECT_FILE}`,
    problem: (value: string | number | null | undefined, problem: string | number | null | undefined) =>
      `${value}：${problem}`,
    noDir: (dir: string | number | null | undefined) => `项目目录下没有 ${dir} 这个目录`,
    readFailed: (PROJECT_FILE: string | number | null | undefined) => `${PROJECT_FILE} 读取失败，没有写`,
    writeFailed: (PROJECT_FILE: string | number | null | undefined, message: string | number | null | undefined) =>
      `写入 ${PROJECT_FILE} 失败：${message}`,
  },
  en: {
    hasProject: (dir: string | number | null | undefined, PROJECT_FILE: string | number | null | undefined) =>
      `The project already has project ${dir}. To change it, edit ${PROJECT_FILE}`,
    problem: (value: string | number | null | undefined, problem: string | number | null | undefined) =>
      `${value}: ${problem}`,
    noDir: (dir: string | number | null | undefined) => `There's no ${dir} folder in the project directory`,
    readFailed: (PROJECT_FILE: string | number | null | undefined) => `Couldn't read ${PROJECT_FILE}, nothing written`,
    writeFailed: (PROJECT_FILE: string | number | null | undefined, message: string | number | null | undefined) =>
      `Couldn't write ${PROJECT_FILE}: ${message}`,
  },
})
