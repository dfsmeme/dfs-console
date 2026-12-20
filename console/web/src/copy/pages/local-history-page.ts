import { bilingual } from '@dfs/contracts'

export const localHistoryCopy = bilingual({
  zh: {
    title: '已解除连接的会话',
    readOnly: '本机只读',
    detail: '连接已解除，只显示当时保存在本机的记录',
    loading: '正在读取本机历史记录…',
    empty: '本机未保存消息',
    changes: '改动记录',
    undone: '已撤销',
    unsent: '未确认送达',
    stopped: '已停止',
    noAnswer: '未记录答复',
  },
  en: {
    title: 'Chats from unlinked computers',
    readOnly: 'Local · Read-only',
    detail: 'Disconnected. Only records saved locally at the time are shown',
    loading: 'Loading local history…',
    empty: 'No messages were saved on this computer',
    changes: 'Changes',
    undone: 'Undone',
    unsent: 'Delivery unconfirmed',
    stopped: 'Stopped',
    noAnswer: 'No response recorded',
  },
})
