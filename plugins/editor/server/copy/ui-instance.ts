import { bilingual } from '@dfs/contracts'

export const uiInstanceCopy = bilingual({
  zh: {
    needSession: '只有工作台转发的、带着登录的请求能取隔离框的地址',
    noProject: '项目不存在',
    badFormat: '格式不对',
    badPaths: 'paths 要是工程里的路径列表',
  },
  en: {
    needSession: 'Only requests forwarded by the console with a session can get the sandbox address',
    noProject: "The project doesn't exist",
    badFormat: 'Invalid format',
    badPaths: 'paths must be a list of paths in the project',
  },
})
