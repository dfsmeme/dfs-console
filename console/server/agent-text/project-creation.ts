import { bilingual } from '@dfs/contracts'

export const projectCreationAgentText = bilingual({
  zh: {
    commit: (name: string) => `chore: 新建项目 (${name})`,
    engine: (engine: string, dir: string) => `视频工程用 ${engine}，在 \`${dir}/\`，是引擎官方命令建的`,
    gsap: (script: string) => `GSAP 装在工程里：页面里引 \`${script}\``,
    hyperframesNotice:
      '截帧、出片、发布照工作台的说明（剪辑的 grab_frames、在剪辑里出片、不发布），这里的预览、截帧、render、publish 命令不用。',
    hyperframesDocs: (dir: string) =>
      `\`${dir}/AGENTS.md\`、\`${dir}/CLAUDE.md\` 里的预览、截帧、render、publish 命令不用，截帧、出片、发布照工作台的说明（剪辑的 grab_frames、在剪辑里出片、不发布）`,
    intro: (name: string) => `这个目录是一条视频的项目：${name}。`,
    storyboard: '- 分镜在分镜插件里，用它的工具读写',
    editor: '- 预览、出片在剪辑里，用剪辑的工具',
  },
  en: {
    commit: (name: string) => `chore: create project (${name})`,
    engine: (engine: string, dir: string) =>
      `The video project uses ${engine}, in \`${dir}/\`, created with the engine’s official command`,
    gsap: (script: string) => `GSAP is installed in the project: pages load \`${script}\``,
    hyperframesNotice:
      'Follow the console instructions for frame grabs, rendering and publishing (the editor’s grab_frames, render in the editor, no publishing); do not use the preview, snapshot, render or publish commands here.',
    hyperframesDocs: (dir: string) =>
      `Do not use the preview, snapshot, render or publish commands in \`${dir}/AGENTS.md\` or \`${dir}/CLAUDE.md\`; follow the console instructions for frame grabs, rendering and publishing (the editor’s grab_frames, render in the editor, no publishing)`,
    intro: (name: string) => `This folder is the project for one video: ${name}.`,
    storyboard: '- The storyboard lives in the Storyboard plugin; read and write it with its tools',
    editor: '- Preview and rendering live in the Editor; use the Editor tools',
  },
})
