import { bilingual } from '@dfs/contracts'

export const newProjectCopy = bilingual({
  zh: {
    badSlug: '短名只能包含小写字母、数字和下划线，如 ai_meeting',
    unverified: '无法核实原项目，请在“全部项目”中核对目录。若项目未建成，请换用其他短名新建',
    chooseEngine: '请选择引擎：Remotion 或 HyperFrames',
    chooseHyperFrames: '请选择引擎：HyperFrames',
    noRemotion: '当前工作台版本不含 Remotion，新建项目只能使用 HyperFrames',
    stepFiles: '创建目录并写入项目文件',
    stepGit: '初始化 git 仓库',
    stepHyperFrames: (hyperframes: string | number | null | undefined) =>
      `用 hyperframes init 创建 ${hyperframes} 项目`,
    stepGsap: '安装 GSAP',
    stepCommit: '提交并加入项目列表',
  },
  en: {
    badSlug: 'The short name uses lowercase letters, digits and underscores, such as ai_meeting',
    unverified:
      'Could not verify the original project. Check the folder in All projects. If creation failed, use a different short name',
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
