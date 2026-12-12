import { bilingual } from '@dfs/contracts'

export const appCopy = bilingual({
  zh: {
    opening: '正在打开…',
    notFound: '页面不存在',
    notFoundDesc: '地址可能有误，或页面已不存在',
    projectDeleted: '对话、分镜表、镜头表、项目目录和专用素材均已删除',
    noProject: '项目不存在',
    noProjectDesc: '可能已从列表移除，或链接有误',
    threadDeleted: '消息和撤销记录已删除，工程中的文件未改动',
    noThread: '对话不存在',
    noThreadDesc: '可能已删除，或其工程已从列表移除',
  },
  en: {
    opening: 'Opening…',
    notFound: 'Page not found',
    notFoundDesc: 'The address may be wrong, or the page no longer exists',
    projectDeleted: 'Chats, storyboard, shot list, project folder and project-only assets were deleted',
    noProject: 'Project not found',
    noProjectDesc: 'It may have been removed from the list, or the link is wrong',
    threadDeleted: "Messages and undo history were deleted. Files in the project weren't changed",
    noThread: 'Chat not found',
    noThreadDesc: 'It may have been deleted, or its project was removed from the list',
  },
})
