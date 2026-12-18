import { bilingual } from '@dfs/contracts'

export const consoleSettingsCopy = bilingual({
  zh: {
    cantCreate: (problem: string | number | null | undefined) => `${problem}，无法新建项目`,
    general: '基础',
    language: '语言',
    newProjectsDir: '新建项目的目录',
    remoteAccess: '远程访问',
    lanDirect: '内网直连',
    lanDirectDescription: '打开后监听所有网卡，只接受内网和 tailnet 的连接',
    machineName: '这台电脑的名字',
    machineNameDescription: '远程项目里别的工作台看到的这台电脑的名字',
    machineNameEmpty: '名字不能空着',
    autoTitles: '自动给会话起标题',
    autoTitlesDescription: '新会话的第一条消息会发给 OpenAI（Codex）或 Google（Gemini）起一个短标题',
    autoTitlesModel: (model: string) => `现在用的是 ${model}`,
  },
  en: {
    cantCreate: (problem: string | number | null | undefined) => `${problem}, so new projects can't be created`,
    general: 'General',
    language: 'Language',
    newProjectsDir: 'New projects folder',
    remoteAccess: 'Remote access',
    lanDirect: 'LAN direct',
    lanDirectDescription: 'Listens on all network interfaces and accepts only LAN and tailnet connections',
    machineName: 'Name of this computer',
    machineNameDescription: 'How other consoles show this computer in remote projects',
    machineNameEmpty: "The name can't be empty",
    autoTitles: 'Name chats automatically',
    autoTitlesDescription:
      "A new chat's first message is sent to OpenAI (Codex) or Google (Gemini) to write a short title",
    autoTitlesModel: (model: string) => `Currently uses ${model}`,
  },
})
