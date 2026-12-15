import { bilingual } from '@dfs/contracts'

export const toolTitlesCopy = bilingual({
  zh: {
    readStoryboard: '读分镜表',
    readPanels: '读取分镜',
    addPanels: '加分镜',
    editPanel: '改一个分镜',
    editStoryboard: '改整份',
    arrange: '挪和删',
    linkAssets: '关联素材',
    viewHistory: '看历史',
    revertVersion: '退回一版',
    readClimbRound: '读爬坡的一轮',
    saveClimbRound: '存爬坡的一轮',
    panelSubject: (number: number) => `第 ${number} 个分镜`,
  },
  en: {
    readStoryboard: 'Read storyboard',
    readPanels: 'Read panels',
    addPanels: 'Add panels',
    editPanel: 'Edit a panel',
    editStoryboard: 'Edit whole storyboard',
    arrange: 'Move and delete',
    linkAssets: 'Link assets',
    viewHistory: 'View history',
    revertVersion: 'Revert to a version',
    readClimbRound: 'Read a hill climb round',
    saveClimbRound: 'Save a hill climb round',
    panelSubject: (number: number) => `Panel ${number}`,
  },
})
