import { bilingual } from '@dfs/contracts'

export const conversationPaneCopy = bilingual({
  zh: {
    emptyRequest: '请填写修改要求',
    providersLoading: '正在检查助手，请稍后发送',
    pickModel: '请先在输入框中选择模型',
    composerNotReady: '输入框尚未就绪，请稍后重试',
    threadTitle: '对话的标题',
    unavailable: (provider: string | number | null | undefined) => `${provider} 暂不可用`,
    newThread: '新建对话',
    disconnected: '与工作台的连接已断开',
    reconnecting: '正在重新连接…',
    history: '对话记录',
    jumpLatest: '跳到最新',
    loading: '正在读取对话…',
    working: '助手正在工作',
  },
  en: {
    emptyRequest: 'Describe the change you want',
    providersLoading: 'Checking agents. Send in a moment',
    pickModel: 'Choose a model in the input first',
    composerNotReady: "The input isn't ready yet. Try again in a moment",
    threadTitle: 'Chat title',
    unavailable: (provider: string | number | null | undefined) => `${provider} is unavailable right now`,
    newThread: 'New chat',
    disconnected: 'Lost connection to the console',
    reconnecting: 'Reconnecting…',
    history: 'Chat history',
    jumpLatest: 'Jump to latest',
    loading: 'Loading chat…',
    working: 'The agent is working',
  },
})
