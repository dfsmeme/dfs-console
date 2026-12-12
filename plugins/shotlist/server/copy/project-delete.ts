import { bilingual } from '@dfs/contracts'

export const projectDeleteCopy = bilingual({
  zh: {
    wrongProject: '这个镜头表进程开的不是这个工程',
    notDeleted: (error: string | number | null | undefined) => `镜头表记录删除失败（${error}）`,
    needAction: '要给 projectId 和 action（check、apply）',
    shots: (shots: number) => `镜头 ${shots} 个`,
  },
  en: {
    wrongProject: "This shot list process isn't serving this project",
    notDeleted: (error: string | number | null | undefined) => `Failed to delete shot list records (${error})`,
    needAction: 'projectId and action (check, apply) are required',
    shots: (shots: number) => `${shots} shots`,
  },
})
