import { bilingual } from '@dfs/contracts'

export const emptyThreadCopy = bilingual({
  zh: {
    newThread: '新会话',
    examples: '例句',
    newIn: '在\u00a0{project} 中新建会话',
    switchProject: (project: string) => `换个项目（现在是 ${project}）`,
  },
  en: {
    newThread: 'New chat',
    examples: 'Examples',
    newIn: 'New chat in\u00a0{project}',
    switchProject: (project: string) => `Switch project (now ${project})`,
  },
})
