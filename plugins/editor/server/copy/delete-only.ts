import { bilingual } from '@dfs/contracts'

export const deleteOnlyCopy = bilingual({
  zh: {
    onlyHosted: '剪辑：只清理的方式只能由工作台按项目启动',
    onlyDelete: '只清理的方式只有删除项目的接口',
    usePost: '用 POST',
    needAction: '要给 projectId 和 action（check、apply）',
    started: (projectId: string | number | null | undefined, port: string | number | null | undefined) =>
      `剪辑：只清理 ${projectId}，端口 ${port}`,
  },
  en: {
    onlyHosted: 'Editor: cleanup-only mode can only be started by the console per project',
    onlyDelete: 'Cleanup-only mode only has the project-delete endpoint',
    usePost: 'Use POST',
    needAction: 'projectId and action (check, apply) are required',
    started: (projectId: string | number | null | undefined, port: string | number | null | undefined) =>
      `Editor: cleanup only ${projectId}, port ${port}`,
  },
})
