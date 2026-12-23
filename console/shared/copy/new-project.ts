import { bilingual } from '@dfs/contracts'

export const newProjectCopy = bilingual({
  zh: {
    badSlug: '短名只能包含小写字母、数字和下划线，如 ai_meeting',
    unverified: '无法核实原项目，请在“全部项目”中核对目录。若项目未建成，请换用其他短名新建',
    stepFiles: '创建目录并写入项目和视频工程',
    stepGit: '初始化 git 仓库',
    stepCommit: '提交并加入项目列表',
  },
  en: {
    badSlug: 'The short name uses lowercase letters, digits and underscores, such as ai_meeting',
    unverified:
      'Could not verify the original project. Check the folder in All projects. If creation failed, use a different short name',
    stepFiles: 'Create the folder with the project file and video project',
    stepGit: 'Initialize the git repository',
    stepCommit: 'Commit and add to the project list',
  },
})
