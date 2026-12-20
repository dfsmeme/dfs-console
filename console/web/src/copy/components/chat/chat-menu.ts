import { bilingual } from '@dfs/contracts'

export const chatMenuCopy = bilingual({
  zh: {
    openFailed: '打开失败',
    revealFailed: '无法定位文件，请确认文件仍在当前工程中。',
    path: '路径',
    sentMessage: '发出的消息',
    message: '消息',
    agentReply: '助手的回复',
    replyMarkdown: '回复的 Markdown',
    reply: '回复',
    link: '链接',
    cardText: '卡片全文',
    steps: '步骤',
  },
  en: {
    openFailed: "Couldn't open",
    revealFailed: "Couldn't show the file. Check that it's still in this project.",
    path: 'path',
    sentMessage: 'Sent message',
    message: 'message',
    agentReply: 'Agent reply',
    replyMarkdown: 'reply Markdown',
    reply: 'reply',
    link: 'link',
    cardText: 'card text',
    steps: 'steps',
  },
})
