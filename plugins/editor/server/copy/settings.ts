import { bilingual } from '@dfs/contracts'

export const settingsCopy = bilingual({
  zh: {
    cantRead: (file: string | number | null | undefined, message: string | number | null | undefined) =>
      `读不了剪辑的清单 ${file}：${message}`,
    badManifest: (file: string | number | null | undefined, problem: string | number | null | undefined) =>
      `剪辑的清单 ${file} 写错了：${problem}`,
    badSettings: (file: string | number | null | undefined, settingsProblem: string | number | null | undefined) =>
      `剪辑的清单 ${file} 里的设置写错了：${settingsProblem}`,
    applyFailed: '剪辑：设置生效时出错：',
  },
  en: {
    cantRead: (file: string | number | null | undefined, message: string | number | null | undefined) =>
      `Can't read Editor's manifest ${file}: ${message}`,
    badManifest: (file: string | number | null | undefined, problem: string | number | null | undefined) =>
      `Editor's manifest ${file} is invalid: ${problem}`,
    badSettings: (file: string | number | null | undefined, settingsProblem: string | number | null | undefined) =>
      `The settings in Editor's manifest ${file} are invalid: ${settingsProblem}`,
    applyFailed: 'Editor: error applying settings:',
  },
})
