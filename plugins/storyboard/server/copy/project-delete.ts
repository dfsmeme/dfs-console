import { bilingual } from '@dfs/contracts'

export const projectDeleteCopy = bilingual({
  zh: {
    wrongProject: '这个分镜进程开的不是这个工程',
    notDeleted: (error: string | number | null | undefined) => `分镜的记录没删掉（${error}）`,
    needAction: '要给 projectId 和 action（check、apply）',
    panelsShots: (panels: number, shots: number) => `分镜 ${panels} 条${shots ? `、镜头 ${shots} 个` : ''}`,
  },
  en: {
    wrongProject: "This storyboard process isn't serving this project",
    notDeleted: (error: string | number | null | undefined) => `The storyboard records weren't deleted (${error})`,
    needAction: 'projectId and action (check, apply) are required',
    panelsShots: (panels: number, shots: number) => `${panels} panels${shots ? `, ${shots} shots` : ''}`,
  },
})
