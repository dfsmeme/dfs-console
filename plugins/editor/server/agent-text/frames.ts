import { bilingual } from '@dfs/contracts'

export const framesText = bilingual({
  zh: {
    k6: (number: unknown) => `第 ${number} 个镜头`,
    k5: '项目还没有工程（.dfs/project.json 没写），请负责人先在时间线里指定项目目录',
    k4: (root: unknown, dir: unknown) => `这个对话的工作树 ${root} 里没有工程目录 ${dir}`,
    k3: (root: unknown, dir: unknown) =>
      `这个对话的工作树 ${root} 里的工程 ${dir} 没有 node_modules（依赖没接过来），截不了；爬坡开的工作树会自动接上主目录的依赖`,
    k2: (error: unknown) => `找镜头失败：${error}。可以先用 \`seconds\` 按秒截`,
    k1: (GRAB_LIMIT: unknown, length: unknown) =>
      `一次最多截 ${GRAB_LIMIT} 张，这次要 ${length} 张（含镜头展开的）；分几次截`,
    k0: '没截到',
  },
  en: {
    k6: (number: unknown) => `shot ${number}`,
    k5: 'The project has no engine yet (.dfs/project.json is missing); ask the user to choose the project folder in the timeline first',
    k4: (root: unknown, dir: unknown) => `This chat's worktree ${root} has no engine folder ${dir}`,
    k3: (root: unknown, dir: unknown) =>
      `The engine ${dir} in this chat's worktree ${root} has no node_modules (dependencies weren't linked), so frames can't be grabbed; worktrees opened by a hill climb link the main folder's dependencies automatically`,
    k2: (error: unknown) => `Finding shots failed: ${error}. You can grab by the second with \`seconds\` for now`,
    k1: (GRAB_LIMIT: unknown, length: unknown) =>
      `At most ${GRAB_LIMIT} frames per call, this call asks for ${length} (counting expanded shots); split it into several calls`,
    k0: 'Nothing captured',
  },
})
