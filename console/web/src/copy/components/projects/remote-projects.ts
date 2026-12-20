import { bilingual } from '@dfs/contracts'

export const remoteProjectsCopy = bilingual({
  zh: {
    openSession: '开会话',
    changed: '权限已变更',
    history: '查看历史',
    render: '出片',
    heading: '远程项目',
    readOnly: '只读',
    upgrade: {
      local: (version?: string) =>
        version ? `本机工作台需升级至 ${version} 或更高版本` : '版本不兼容，需升级本机工作台',
      peer: (version?: string) =>
        version ? `项目所在机需升级至 ${version} 或更高版本` : '版本不兼容，需升级项目所在机',
    },
    status: {
      online: '已连上',
      offline: '无法连接',
      revoked: '已收回',
      expired: '已到期',
      unconfirmed: '待核对指纹',
      noRead: '没有读取权限',
      unavailable: '暂时无法开会话',
    },
    preview: '实时预览和成片在项目所在机，截帧和缩略图为草稿',
    scopes: '能做的事',
    scopeNames: { read: '读', edit: '改', check: '检查', render: '出片' },
    expiresAt: (time: string) => `到 ${time}`,
    manage: '管理连接',
    previewThere: (machine: string) =>
      `剪辑页的实时预览在 ${machine} 本机打开；这里看助手截的帧和出片的缩略图，都算草稿，成片留在 ${machine}`,
  },
  en: {
    openSession: 'New session',
    changed: 'Access changed',
    history: 'View history',
    render: 'Render',
    heading: 'Remote projects',
    readOnly: 'Read only',
    upgrade: {
      local: (version?: string) =>
        version ? `Update this console to ${version} or later` : 'Incompatible versions. Update this console',
      peer: (version?: string) =>
        version ? `Update the project host to ${version} or later` : 'Incompatible versions. Update the project host',
    },
    status: {
      online: 'Connected',
      offline: "Can't connect",
      revoked: 'Revoked',
      expired: 'Expired',
      unconfirmed: 'Fingerprint not checked',
      noRead: 'No read access',
      unavailable: 'New session unavailable',
    },
    preview: 'Live preview and final videos stay on the project host. Frames and thumbnails are drafts',
    scopes: 'Allowed',
    scopeNames: { read: 'Read', edit: 'Edit', check: 'Check', render: 'Render' },
    expiresAt: (time: string) => `Until ${time}`,
    manage: 'Manage connections',
    previewThere: (machine: string) =>
      `Open the live Editor preview on ${machine} itself. Here you see the frames the agent grabs and render thumbnails, as drafts; finished videos stay on ${machine}`,
  },
})
