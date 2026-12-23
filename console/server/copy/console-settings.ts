import { bilingual } from '@dfs/contracts'

export const consoleSettingsCopy = bilingual({
  zh: {
    composerPredictions: '下一句建议',
    composerPredictionsDescription:
      '助手回复后，输入框为空时显示建议。Claude 和使用工作台登录的 Codex 可能额外消耗模型额度。本机登录的 Codex、Antigravity 和 Pi 仅从回复中提取建议，不额外调用模型。',
    cantCreate: (problem: string | number | null | undefined) => `${problem}，无法新建项目`,
    general: '基础',
    language: '语言',
    newProjectsDir: '新建项目的目录',
    remoteAccess: '远程访问',
    remoteAccessDescription: '手机和其他电脑的浏览器通过 Tailscale HTTPS 地址访问',
    lanDirect: '内网直连',
    lanDirectDescription: '桌面客户端通过内网或 Tailscale IP 连接，工作台互连仅使用 Tailscale IP',
    machineName: '本机名称',
    machineNameDescription: '其他工作台在远程项目中看到的本机名称',
    machineNameEmpty: '名称不能为空',
    autoTitles: '自动生成会话标题',
    autoTitlesDescription: '调用对应的助手，根据新会话的首条消息生成简短标题',
    autoTitlesModel: (model: string) => `当前模型：${model}`,
  },
  en: {
    composerPredictions: 'Next message suggestions',
    composerPredictionsDescription:
      'Suggestions appear in the empty message box after the assistant replies. Claude and Codex with console sign-in may use extra quota or incur charges. Codex with local sign-in, Antigravity and Pi extract suggestions from the reply without extra model requests.',
    cantCreate: (problem: string | number | null | undefined) => `${problem}, so new projects can't be created`,
    general: 'General',
    language: 'Language',
    newProjectsDir: 'New projects folder',
    remoteAccess: 'Remote access',
    remoteAccessDescription: 'Browsers on phones and other computers use the Tailscale HTTPS address',
    lanDirect: 'LAN direct',
    lanDirectDescription:
      'Desktop clients connect over the LAN or a Tailscale IP. Other consoles only use a Tailscale IP',
    machineName: 'Name of this computer',
    machineNameDescription: 'How other consoles show this computer in remote projects',
    machineNameEmpty: "The name can't be empty",
    autoTitles: 'Name chats automatically',
    autoTitlesDescription:
      'Uses the corresponding agent to generate a short title from the first message in a new chat',
    autoTitlesModel: (model: string) => `Current model: ${model}`,
  },
})
