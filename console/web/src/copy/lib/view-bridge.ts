import { bilingual } from '@dfs/contracts'

export const viewBridgeCopy = bilingual({
  zh: {
    notReady: '会话栏尚未就绪，请稍后发送',
    badRequest: '消息格式错误，未处理',
    openNotReady: '工作台尚未就绪，请稍后重试',
    linkRefused: '只能打开工作台内的地址',
    citeGone: '这次引用已失效，请重新引用',
    sendFailed: '发送失败',
    pickTitle: '选择文件夹',
    pickConfirm: '选择',
  },
  en: {
    notReady: "The chat isn't ready yet. Send again in a moment",
    badRequest: "The message is malformed and wasn't handled",
    openNotReady: "The console isn't ready yet. Try again in a moment",
    linkRefused: 'Only console addresses can be opened',
    citeGone: 'This reference request has expired. Add it to the chat again',
    sendFailed: "Couldn't send",
    pickTitle: 'Choose a folder',
    pickConfirm: 'Choose',
  },
})
