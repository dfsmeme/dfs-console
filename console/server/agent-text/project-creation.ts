import { bilingual } from '@dfs/contracts'

export const projectCreationAgentText = bilingual({
  zh: {
    commit: (name: string) => `chore: 新建项目 (${name})`,
    video: (dir: string) =>
      `- 视频工程在 \`${dir}/\`，入口是 \`index.html\`，做法不限，约定见剪辑的说明。当前工程和目录以 \`.dfs/project.json\` 为准`,
    intro: (name: string) => `这个目录是一条视频的项目：${name}。`,
    storyboard: '- 文案和分镜在分镜表插件里，镜头、关键帧和动效在镜头表插件里，用它们的工具读写',
    editor: '- 预览、出片在剪辑里，用剪辑的工具',
  },
  en: {
    commit: (name: string) => `chore: create project (${name})`,
    video: (dir: string) =>
      `- The video project is in \`${dir}/\`, opening from \`index.html\`. Build it any way you like; the Editor instructions cover what it must provide. Read the current project and folder from \`.dfs/project.json\``,
    intro: (name: string) => `This folder is the project for one video: ${name}.`,
    storyboard:
      '- The script and panels live in the Storyboard plugin, shots, keyframes and motions in the Shot list plugin; read and write them with their tools',
    editor: '- Preview and rendering live in the Editor; use the Editor tools',
  },
})
