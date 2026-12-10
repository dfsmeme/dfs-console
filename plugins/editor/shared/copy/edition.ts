import { bilingual } from '@dfs/contracts'

export const editionCopy = bilingual({
  zh: {
    remotionProject:
      '这个项目的工程是 Remotion，这个版本的工作台不带 Remotion，剪辑打不开它；新建一个 HyperFrames 项目，或用带 Remotion 的自用版打开',
    hyperframesOnly: '这个版本的工作台不带 Remotion，只能指定 HyperFrames 工程',
  },
  en: {
    remotionProject:
      "This project uses Remotion, which this console edition doesn't include, so Editor can't open it. Create a HyperFrames project, or open it with the personal edition that includes Remotion",
    hyperframesOnly: "This console edition doesn't include Remotion. Only HyperFrames projects can be set",
  },
})
