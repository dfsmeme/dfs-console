import { bilingual } from '@dfs/contracts'

export const projectBarCopy = bilingual({
  zh: {
    current: '当前项目',
    unnamed: '这个项目',
    gone: '项目已移除，不能引用和加入',
    handOff: '引用到会话',
    add: '加入项目',
    place: '改位置',
    again: '再加一份',
    added: '已加入',
    used: '使用中',
    remove: '移出项目',
    removed: '已移出项目',
    addFailed: '没加入项目',
    removeFailed: '没移出项目',
  },
  en: {
    current: 'Current project',
    unnamed: 'This project',
    gone: "The project was removed, so you can't add to it or its chat",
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
