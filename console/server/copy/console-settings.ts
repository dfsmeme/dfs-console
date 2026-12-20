import { bilingual } from '@dfs/contracts'

export const consoleSettingsCopy = bilingual({
  zh: {
    composerPredictions: '下一句建议',
    composerPredictionsDescription:
      '在空输入框里建议下一句，按 Tab 或点按可编辑。用工作台登录的 Codex 和 Claude 可能额外消耗模型额度。用本机登录的 Codex、Antigravity 和 Pi 只在本地提取回复中明确的下一步。',
    cantCreate: (problem: string | number | null | undefined) => `${problem}，无法新建项目`,
    general: '基础',
    language: '语言',
    newProjectsDir: '新建项目的目录',
    remoteAccess: '远程访问',
    lanDirect: '内网直连',
    lanDirectDescription:
      '桌面客户端可通过局域网或 Tailscale IP 直连，工作台之间可通过 Tailscale IP 互连。只用本机或 Tailscale HTTPS 时可关闭。',
    machineName: '这台电脑的名字',
    machineNameDescription: '远程项目里别的工作台看到的这台电脑的名字',
    machineNameEmpty: '名字不能空着',
    autoTitles: '自动给会话起标题',
    autoTitlesDescription: '调用对应的智能体，根据新会话的第一条消息生成简短标题。',
    autoTitlesModel: (model: string) => `现在用的是 ${model}`,
  },
  en: {
    composerPredictions: 'Next message suggestions',
    composerPredictionsDescription:
      'Press Tab or tap a suggestion in the empty message box to edit it. Claude and Codex with console sign-in may use extra quota or incur additional costs. For Codex with local sign-in, Antigravity and Pi, the console only extracts explicit next steps locally from the reply.',
    cantCreate: (problem: string | number | null | undefined) => `${problem}, so new projects can't be created`,
    general: 'General',
    language: 'Language',
    newProjectsDir: 'New projects folder',
    remoteAccess: 'Remote access',
    lanDirect: 'LAN direct',
    lanDirectDescription:
      'Desktop clients can connect over the LAN or via a Tailscale IP. Other consoles can connect via a Tailscale IP. You can turn this off if you only use this computer or Tailscale HTTPS.',
    machineName: 'Name of this computer',
    machineNameDescription: 'How other consoles show this computer in remote projects',
    machineNameEmpty: "The name can't be empty",
    autoTitles: 'Name chats automatically',
    autoTitlesDescription: "Calls the corresponding agent to generate a short title from a new chat's first message.",
    autoTitlesModel: (model: string) => `Currently uses ${model}`,
  },
})
