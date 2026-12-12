import { bilingual } from '@dfs/contracts'

export const deleteOnlyCopy = bilingual({
  zh: {
    onlyHosted: '分镜：只清理的方式只能由工作台按项目启动',
    onlyDelete: '只清理的方式只有删除工程的接口',
    started: (projectId: string | number | null | undefined, port: string | number | null | undefined) =>
      `分镜：只清理 ${projectId}，端口 ${port}`,
  },
  en: {
    onlyHosted: 'Storyboard: cleanup-only mode can only be started by the console per project',
    onlyDelete: 'Cleanup-only mode only has the project-delete endpoint',
    started: (projectId: string | number | null | undefined, port: string | number | null | undefined) =>
      `Storyboard: cleanup only ${projectId}, port ${port}`,
  },
})
