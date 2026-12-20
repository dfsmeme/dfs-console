import { describe, expect, it } from 'vitest'
import { PluginManifest } from './plugin.ts'
import {
  clipProjectDeleteItems,
  PROJECT_DELETE_ITEMS_LIMIT,
  ProjectDeleteReport,
  ProjectDeleteRequest,
  projectDeleteErrorReason,
} from './project-delete.ts'

const plugin = {
  id: 'storyboard',
  name: '分镜',
  scope: 'project',
  command: ['tsx', 'server/main.ts', '--repo', '{repoDir}', '--port', '{port}', '--base', '{base}'],
  health: 'api/health',
}

describe('删除项目时问插件', () => {
  it('清单可以声明 projectDelete，是相对插件前缀的路径', () => {
    expect(PluginManifest.parse(plugin).projectDelete).toBeUndefined()
    expect(PluginManifest.parse({ ...plugin, projectDelete: 'api/project-delete' }).projectDelete).toBe(
      'api/project-delete',
    )
    expect(PluginManifest.safeParse({ ...plugin, projectDelete: '/api/project-delete' }).success).toBe(false)
  })

  it('请求只认合法项目 ID 和两种动作，可附工作台登记的目录', () => {
    const projectId = 'prj_01J9Z8Y7X6W5V4T3S2R1Q0P9N8'
    expect(ProjectDeleteRequest.safeParse({ projectId, action: 'check' }).success).toBe(true)
    expect(ProjectDeleteRequest.parse({ projectId, action: 'check', projectDir: '/外拍' }).projectDir).toBe('/外拍')
    expect(ProjectDeleteRequest.safeParse({ projectId, action: 'drop' }).success).toBe(false)
    expect(ProjectDeleteRequest.safeParse({ projectId: '../x', action: 'apply' }).success).toBe(false)
  })

  it('回的报告缺的字段按空的补', () => {
    expect(ProjectDeleteReport.parse({ deletes: [{ text: '分镜 3 条' }] })).toEqual({
      blocked: null,
      deletes: [{ text: '分镜 3 条', items: [] }],
      keeps: [],
      failures: [],
    })
    expect(ProjectDeleteReport.parse({ failures: [{ text: '没删掉' }] }).failures).toEqual([
      { text: '没删掉', path: null },
    ])
  })

  it('条目多了截成上限，最后一项写还有几项', () => {
    const items = Array.from({ length: PROJECT_DELETE_ITEMS_LIMIT + 5 }, (_, index) => `素材 ${index}`)
    const clipped = clipProjectDeleteItems(items)
    expect(clipped).toHaveLength(PROJECT_DELETE_ITEMS_LIMIT)
    expect(clipped.at(-1)).toBe('还有 6 项')
  })

  it('删不掉的原因写成负责人看得懂的话', () => {
    expect(projectDeleteErrorReason(Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' }))).toBe(
      '没有权限',
    )
    expect(projectDeleteErrorReason(new Error('磁盘满了'))).toBe('磁盘满了')
    expect(projectDeleteErrorReason(null)).toBe('原因未知')
  })
})
