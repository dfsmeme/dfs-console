import { bilingual } from '@dfs/contracts'

export const emptyThreadCopy = bilingual({
  zh: {
    newThread: '新会话',
    examples: '例句',
    newIn: '在\u00a0{project} 中新建会话',
    switchProject: (project: string) => `切换项目（当前为 ${project}）`,
  },
  en: {
    newThread: 'New chat',
    examples: 'Examples',
    newIn: 'New chat in\u00a0{project}',
    switchProject: (project: string) => `Switch project (current: ${project})`,
  },
})
