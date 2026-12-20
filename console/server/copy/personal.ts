import { CLAUDE_SUBSCRIPTION } from '../../shared/edition.ts'

export const personalCopy = {
  zh: {
    notInstalledLogin: CLAUDE_SUBSCRIPTION
      ? (claudeInstallCommand: string | number | null | undefined) =>
          `本机未安装 claude：在终端中安装 Claude Code（${claudeInstallCommand}），再执行 claude auth login 登录`
      : (_claudeInstallCommand: string | number | null | undefined) => '',
    signedOut: CLAUDE_SUBSCRIPTION ? 'Claude Code 未登录：在终端中执行 claude auth login，登录后点"重新检查"' : '',
    signedOutDir: CLAUDE_SUBSCRIPTION
      ? (configDir: string | number | null | undefined, configDir2: string | number | null | undefined) =>
          `Claude Code 在配置目录 ${configDir} 中未登录：在终端中执行 CLAUDE_CONFIG_DIR=${configDir2} claude auth login，登录后点"重新检查"`
      : (_configDir: string | number | null | undefined, _configDir2: string | number | null | undefined) => '',
  },
  en: {
    notInstalledLogin: CLAUDE_SUBSCRIPTION
      ? (claudeInstallCommand: string | number | null | undefined) =>
          `claude is not installed. Install Claude Code in a terminal (${claudeInstallCommand}), then run claude auth login to sign in`
      : (_claudeInstallCommand: string | number | null | undefined) => '',
    signedOut: CLAUDE_SUBSCRIPTION
      ? 'Claude Code is not signed in. Run claude auth login in a terminal, then click "Check again"'
      : '',
    signedOutDir: CLAUDE_SUBSCRIPTION
      ? (configDir: string | number | null | undefined, configDir2: string | number | null | undefined) =>
          `Claude Code is not signed in for config folder ${configDir}. Run CLAUDE_CONFIG_DIR=${configDir2} claude auth login in a terminal, then click "Check again"`
      : (_configDir: string | number | null | undefined, _configDir2: string | number | null | undefined) => '',
  },
}
