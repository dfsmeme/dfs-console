import { bilingual } from '@dfs/contracts'

export const projectBarCopy = bilingual({
  zh: {
    current: '当前项目',
    unnamed: '这个项目',
    gone: '项目已移除，不能引用和加入',
    handOff: '引用到会话',
    add: '加入项目',
    place: '更改位置',
    again: '添加副本',
    added: '已加入',
    used: '使用中',
    remove: '移出项目',
    removed: '已移出项目',
    addFailed: '加入项目失败',
    removeFailed: '移出项目失败',
  },
  en: {
    current: 'Current project',
    unnamed: 'This project',
    gone: 'Project removed. Assets can’t be added to the project or chat',
    handOff: 'Add to chat',
    add: 'Add to project',
    place: 'Change location',
    again: 'Add a copy',
    added: 'Added',
    used: 'In use',
    remove: 'Remove from project',
    removed: 'Removed from project',
    addFailed: "Couldn't add to the project",
    removeFailed: "Couldn't remove from the project",
  },
})
