import { bilingual } from '@dfs/contracts'

export const registryCopy = bilingual({
  zh: {
    disabled: (provider: string | number | null | undefined) => `${provider} 已停用，请在设置中启用`,
    noProvider: 'provider 不存在',
    updating: (id: string | number | null | undefined) => `${id} 正在更新`,
    notInstalled: (id: string | number | null | undefined) => `本机未安装 ${id}`,
    runToUpdate: (command: string | number | null | undefined, id: string | number | null | undefined) =>
      `在终端中执行 ${command} 更新 ${id}`,
    updateWithTool: (id: string | number | null | undefined) => `用安装 ${id} 的工具更新`,
    installedWith: (
      id: string | number | null | undefined,
      method: string | number | null | undefined,
      display: string | number | null | undefined,
    ) => `${id} 通过 ${method} 安装，请在终端中执行 ${display} 更新`,
    unknownMethod: (id: string | number | null | undefined) => `无法识别 ${id} 的安装方式，请用安装它的工具更新`,
    running: (display: string | number | null | undefined) => `正在执行 ${display}`,
    checkingVersion: '正在检查已安装的版本',
    updated: (version: string | number | null | undefined) => `已更新到 ${version}，下一轮起使用新版本`,
    unchanged: '命令已完成，但版本未变',
    updateFailed: '更新命令执行失败，请在终端中执行以下命令更新',
  },
  en: {
    disabled: (provider: string | number | null | undefined) => `${provider} is turned off. Turn it on in Settings`,
    noProvider: 'Provider not found',
    updating: (id: string | number | null | undefined) => `${id} is updating`,
    notInstalled: (id: string | number | null | undefined) => `${id} is not installed on this machine`,
    runToUpdate: (command: string | number | null | undefined, id: string | number | null | undefined) =>
      `Run ${command} in a terminal to update ${id}`,
    updateWithTool: (id: string | number | null | undefined) => `Update ${id} with the tool you installed it with`,
    installedWith: (
      id: string | number | null | undefined,
      method: string | number | null | undefined,
      display: string | number | null | undefined,
    ) => `${id} was installed with ${method}. Run ${display} in a terminal to update`,
    unknownMethod: (id: string | number | null | undefined) =>
      `Can't tell how ${id} was installed. Update it with the tool you installed it with`,
    running: (display: string | number | null | undefined) => `Running ${display}`,
    checkingVersion: 'Checking the installed version',
    updated: (version: string | number | null | undefined) =>
      `Updated to ${version}. The new version is used from the next turn`,
    unchanged: "The command finished, but the version didn't change",
    updateFailed: 'The update command failed. Run the command below in a terminal to update',
  },
})
