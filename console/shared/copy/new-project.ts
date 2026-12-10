import { bilingual } from '@dfs/contracts'

export const newProjectCopy = bilingual({
  zh: {
    badNumber: '编号须为三位数字，如 003',
    badSlug: '短名只能包含小写字母、数字和下划线，如 ai_meeting',
    chooseEngine: '请选择引擎：Remotion 或 HyperFrames',
    chooseHyperFrames: '请选择引擎：HyperFrames',
    noRemotion: '这个版本的工作台不带 Remotion，新建项目只能用 HyperFrames',
    stepFiles: '创建目录并写入项目文件',
    stepGit: '初始化 git 仓库',
    stepHyperFrames: (hyperframes: string | number | null | undefined) =>
      `用 hyperframes init 创建 ${hyperframes} 工程`,
    stepGsap: '安装 GSAP',
    stepCommit: '提交并加入项目列表',
  },
  en: {
    badNumber: 'The number is three digits, such as 003',
    badSlug: 'The short name uses lowercase letters, digits and underscores, such as ai_meeting',
    chooseEngine: 'Choose an engine: Remotion or HyperFrames',
    chooseHyperFrames: 'Choose an engine: HyperFrames',
    noRemotion: "This console version doesn't include Remotion, so new projects can only use HyperFrames",
    stepFiles: 'Create the folder and write the project file',
    stepGit: 'Initialize the git repository',
    stepHyperFrames: (hyperframes: string | number | null | undefined) =>
      `Create the ${hyperframes} project with hyperframes init`,
    stepGsap: 'Install GSAP',
    stepCommit: 'Commit and add to the project list',
  },
})
