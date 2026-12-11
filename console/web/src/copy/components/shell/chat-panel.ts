import { bilingual } from '@dfs/contracts'

export const chatPanelCopy = bilingual({
  zh: {
    running: '，助手正在工作',
    waiting: '，等待回应',
    toggle: (contentLabel: string | number | null | undefined) => `切换对话和${contentLabel}`,
    threadTab: (activity: string | number | null | undefined) => `对话${activity}`,
    thread: '对话',
    openPanel: '打开工作面板',
    resize: '对话和工作面板的宽度',
  },
  en: {
    running: ', agent is working',
    waiting: ', waiting for reply',
    toggle: (contentLabel: string | number | null | undefined) => `Switch between chat and ${contentLabel}`,
    threadTab: (activity: string | number | null | undefined) => `Chat${activity}`,
    thread: 'Chat',
    openPanel: 'Open work panel',
    resize: 'Width of chat and work panel',
  },
})
