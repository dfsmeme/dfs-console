import { bilingual } from '@dfs/contracts'

export const consoleSettingsCopy = bilingual({
  zh: {
    cantCreate: (problem: string | number | null | undefined) => `${problem}，无法新建工程`,
    general: '基础',
    language: '语言',
    newProjectsDir: '新建工程的目录',
    remoteAccess: '远程访问',
    lanDirect: '内网直连',
    lanDirectDescription: '打开后监听所有网卡，只接受内网和 tailnet 的连接',
    autoTitles: '自动给对话起标题',
    autoTitlesDescription: '新对话的第一条消息会发给 OpenAI（Codex）或 Google（Gemini）起一个短标题',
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
    autoTitles: 'Name chats automatically',
    autoTitlesDescription:
      "A new chat's first message is sent to OpenAI (Codex) or Google (Gemini) to write a short title",
    autoTitlesModel: (model: string) => `Currently uses ${model}`,
  },
})
