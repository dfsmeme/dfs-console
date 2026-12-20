import { bilingual } from '@dfs/contracts'

export const remoteProjectsCopy = bilingual({
  zh: {
    openSession: '新建会话',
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
      online: '已连接',
      offline: '无法连接',
      revoked: '已收回',
      expired: '已到期',
      unconfirmed: '待核对指纹',
      noRead: '没有读取权限',
      unavailable: '暂时无法新建会话',
    },
    preview: '实时预览和成片在项目所在机，截帧和缩略图为草稿',
    scopes: '操作权限',
    scopeNames: { read: '读', edit: '改', check: '检查', render: '出片' },
    expiresAt: (time: string) => `到 ${time}`,
    manage: '管理连接',
    previewThere: (machine: string) =>
      `请在 ${machine} 上打开剪辑页实时预览。此处的助手截帧和出片缩略图均为草稿，成片保留在 ${machine}`,
  },
  en: {
    openSession: 'New chat',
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
      unavailable: 'New chat unavailable',
    },
    preview: 'Live preview and final videos stay on the project host. Frames and thumbnails are drafts',
    scopes: 'Permissions',
    scopeNames: { read: 'Read', edit: 'Edit', check: 'Check', render: 'Render' },
    expiresAt: (time: string) => `Until ${time}`,
    manage: 'Manage connections',
    previewThere: (machine: string) =>
      `Open the live Editor preview on ${machine}. Agent captures and render thumbnails shown here are drafts. Final videos stay on ${machine}`,
  },
})
