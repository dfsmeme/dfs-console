import { bilingual } from '@dfs/contracts'

export const runtimeModeConfigCopy = bilingual({
  zh: {
    supervised: '每次询问',
    supervisedClaude: '修改文件、会改动内容的命令先询问；只读命令（如 ls、grep）直接执行',
    supervisedCodex:
      '修改文件先询问；命令在只读沙箱中执行，只读命令（如 ls、rg）直接执行，需要写入或联网时执行失败，助手申请后再询问',
    supervisedAntigravity: '执行命令、调用其他工具先询问；修改工程中的文件按 agy 自身的权限设置，可能不询问',
    supervisedPi: '修改文件、执行命令、调用其他工具先询问；读文件、搜索和工作台、插件的工具直接执行',
    autoEdits: '自动接受文件修改',
    autoEditsClaude: '修改文件不询问；其他会改动内容的命令先询问，只读命令直接执行',
    autoEditsCodex: '修改工程中的文件、在工程中执行命令均不询问；需要联网或改动工程外的内容时先询问',
    autoEditsAntigravity: '修改工程中的文件不询问；执行命令先询问',
    autoEditsPi: '修改工程中的文件不询问；修改工程外的文件、执行命令、调用其他工具先询问',
    auto: '由助手判断',
    autoDesc: '常规操作由助手自行批准，不确定时再询问',
    full: '全部放行',
    fullDesc: '命令和文件修改均不询问',
  },
  en: {
    supervised: 'Ask every time',
    supervisedClaude:
      'Asks before editing files or running commands that change things. Read-only commands (like ls, grep) run directly',
    supervisedCodex:
      'Asks before editing files. Commands run in a read-only sandbox: read-only commands (like ls, rg) run directly, and ones that need to write or go online fail until the agent asks',
    supervisedAntigravity:
      "Asks before running commands or calling other tools. Edits to project files follow agy's own permission settings and may not ask",
    supervisedPi:
      'Asks before editing files, running commands or calling other tools. Reading files, searching, and console and plugin tools run directly',
    autoEdits: 'Auto-accept file edits',
    autoEditsClaude:
      'Edits files without asking. Asks before other commands that change things. Read-only commands run directly',
    autoEditsCodex:
      'Edits project files and runs commands in the project without asking. Asks before going online or changing anything outside the project',
    autoEditsAntigravity: 'Edits project files without asking. Asks before running commands',
    autoEditsPi:
      'Edits project files without asking. Asks before editing files outside the project, running commands or calling other tools',
    auto: 'Let the agent decide',
    autoDesc: 'The agent approves routine actions itself and asks when unsure',
    full: 'Allow everything',
    fullDesc: 'Never asks before commands or file edits',
  },
})
