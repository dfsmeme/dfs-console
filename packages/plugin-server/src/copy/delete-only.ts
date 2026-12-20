import { bilingual } from '@dfs/contracts'

export const deleteOnlyCopy = bilingual({
  zh: {
    needAction: '要给 projectId 和 action（check、apply）',
    onlyHosted: (name: string) => `${name}：只清理的方式只能由工作台按项目启动`,
    onlyDelete: '只清理的方式只有删除项目的接口',
    started: (name: string, projectId: string, port: number) => `${name}：只清理 ${projectId}，端口 ${port}`,
  },
  en: {
    needAction: 'projectId and action (check, apply) are required',
    onlyHosted: (name: string) => `${name}: cleanup-only mode can only be started by the console per project`,
    onlyDelete: 'Cleanup-only mode only has the project-delete endpoint',
    started: (name: string, projectId: string, port: number) => `${name}: cleanup only ${projectId}, port ${port}`,
  },
})
