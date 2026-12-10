import { bilingual } from '@dfs/contracts'

export const projectCreationAgentText = bilingual({
  zh: {
    commit: (name: string) => `chore: 新建项目 (${name})`,
    engine: (engine: string, dir: string) => `视频工程用 ${engine}，在 \`${dir}/\`，是引擎官方命令建的`,
    gsap: (script: string) => `GSAP 装在工程里：页面里引 \`${script}\``,
    intro: (name: string) => `这个目录是一条视频的项目：${name}。`,
    storyboard: '- 分镜在分镜插件里，用它的工具读写',
    editor: '- 预览、出片在剪辑里，用剪辑的工具',
  },
  en: {
    commit: (name: string) => `chore: create project (${name})`,
    engine: (engine: string, dir: string) =>
      `The video project uses ${engine}, in \`${dir}/\`, created with the engine’s official command`,
    gsap: (script: string) => `GSAP is installed in the project: pages load \`${script}\``,
    intro: (name: string) => `This folder is the project for one video: ${name}.`,
    storyboard: '- The storyboard lives in the Storyboard plugin; read and write it with its tools',
    editor: '- Preview and rendering live in the Editor; use the Editor tools',
  },
})
