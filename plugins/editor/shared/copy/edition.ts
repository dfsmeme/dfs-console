import { bilingual } from '@dfs/contracts'

export const editionCopy = bilingual({
  zh: {
    remotionProject:
      '这个项目用的是 Remotion，当前版本工作台不带 Remotion，剪辑无法打开；可新建项目，或用带 Remotion 的自用版打开',
    hyperframesOnly: '这个版本的工作台不带 Remotion，不能指定 Remotion 项目',
  },
  en: {
    remotionProject:
      "This project uses Remotion, which this console edition doesn't include, so Editor can't open it. Create a new project, or open it with the personal edition that includes Remotion",
    hyperframesOnly: "This console edition doesn't include Remotion. Remotion projects can't be set",
  },
})
