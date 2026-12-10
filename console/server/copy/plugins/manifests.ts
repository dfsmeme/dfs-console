import { bilingual } from '@dfs/contracts'

export const manifestsCopy = bilingual({
  zh: {
    readFailed: (message: string | number | null | undefined) => `读取清单失败：${message}`,
    reservedId: (id: string | number | null | undefined) => `插件 ID ${id} 是工作台自己用的，换一个`,
    duplicateId: (id: string | number | null | undefined) => `插件 ID ${id} 重复`,
    badSettings: (file: string | number | null | undefined, settingsProblem: string | number | null | undefined) =>
      `清单 ${file} 中的设置有误：${settingsProblem}`,
  },
  en: {
    readFailed: (message: string | number | null | undefined) => `Failed to read the manifest: ${message}`,
    reservedId: (id: string | number | null | undefined) =>
      `Plugin ID ${id} is reserved by the console. Choose another`,
    duplicateId: (id: string | number | null | undefined) => `Plugin ID ${id} is repeated`,
    badSettings: (file: string | number | null | undefined, settingsProblem: string | number | null | undefined) =>
      `The settings in manifest ${file} are invalid: ${settingsProblem}`,
  },
})
