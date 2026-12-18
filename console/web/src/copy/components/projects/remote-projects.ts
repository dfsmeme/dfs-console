import { bilingual } from '@dfs/contracts'

export const remoteProjectsCopy = bilingual({
  zh: {
    openSession: '开会话',
    changed: '权限已变更',
    history: '查看历史',
    render: '出片',
    heading: '远程项目',
    machineProject: (machine: string, project: string) => `${machine} / ${project}`,
    status: {
      online: '已连上',
      offline: '连不上',
      revoked: '已收回',
      expired: '已到期',
      unconfirmed: '待核对指纹',
      noRead: '没有读取权限',
      unavailable: '暂时无法开会话',
    },
    scopes: '能做的事',
    scopeNames: { read: '读', edit: '改', check: '检查', render: '出片' },
    expiresAt: (time: string) => `到 ${time}`,
    manage: '在设置里管',
    previewThere: (machine: string) =>
      `剪辑页的实时预览在 ${machine} 本机打开；这里看助手截的帧和出片的缩略图，都算草稿，成片留在 ${machine}`,
  },
  en: {
    openSession: 'New session',
    changed: 'Access changed',
    history: 'View history',
    render: 'Render',
    heading: 'Remote projects',
    machineProject: (machine: string, project: string) => `${machine} / ${project}`,
    status: {
      online: 'Connected',
      offline: 'Not reachable',
      revoked: 'Revoked',
      expired: 'Expired',
      unconfirmed: 'Fingerprint not checked',
      noRead: 'No read access',
      unavailable: 'New session unavailable',
    },
    scopes: 'Allowed',
    scopeNames: { read: 'Read', edit: 'Edit', check: 'Check', render: 'Render' },
    expiresAt: (time: string) => `Until ${time}`,
    manage: 'Manage in settings',
    previewThere: (machine: string) =>
      `Open the live Editor preview on ${machine} itself. Here you see the frames the agent grabs and render thumbnails, as drafts; finished videos stay on ${machine}`,
  },
})
