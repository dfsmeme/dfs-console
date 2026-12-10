import { bilingual } from '@dfs/contracts'

export const settingsCopy = bilingual({
  zh: {
    manifestReadFailed: (file: string | number | null | undefined, message: string | number | null | undefined) =>
      `素材的清单 ${file} 读取失败：${message}`,
    manifestBad: (file: string | number | null | undefined, problem: string | number | null | undefined) =>
      `素材的清单 ${file} 格式错误：${problem}`,
    manifestSettingsBad: (
      file: string | number | null | undefined,
      settingsProblem: string | number | null | undefined,
    ) => `素材的清单 ${file} 中的设置格式错误：${settingsProblem}`,
    applyFailed: '素材：设置生效时出错：',
  },
  en: {
    manifestReadFailed: (file: string | number | null | undefined, message: string | number | null | undefined) =>
      `Couldn't read the assets manifest ${file}: ${message}`,
    manifestBad: (file: string | number | null | undefined, problem: string | number | null | undefined) =>
      `The assets manifest ${file} is malformed: ${problem}`,
    manifestSettingsBad: (
      file: string | number | null | undefined,
      settingsProblem: string | number | null | undefined,
    ) => `Settings in the assets manifest ${file} are malformed: ${settingsProblem}`,
    applyFailed: 'Assets: error applying settings: ',
  },
})
