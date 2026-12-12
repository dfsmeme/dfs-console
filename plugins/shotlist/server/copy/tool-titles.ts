import { bilingual } from '@dfs/contracts'

export const toolTitlesCopy = bilingual({
  zh: {
    readShotList: '读镜头表',
    readShots: '读镜头',
    addShots: '加镜头',
    editShot: '改一个镜头',
    arrange: '挪和删',
    addMotions: '加动效',
    editMotion: '改一条动效',
    viewKeyframes: '看关键帧',
    viewHistory: '看历史',
    revertVersion: '退回一版',
    shotSubject: (numbers: string) => `第 ${numbers} 个镜头`,
    motionSubject: (id: string) => `动效 ${id}`,
    andMore: (shown: string, total: number) => `${shown} 等 ${total} 个`,
  },
  en: {
    readShotList: 'Read shot list',
    readShots: 'Read shots',
    addShots: 'Add shots',
    editShot: 'Edit a shot',
    arrange: 'Move and delete',
    addMotions: 'Add motions',
    editMotion: 'Edit a motion',
    viewKeyframes: 'View keyframes',
    viewHistory: 'View history',
    revertVersion: 'Revert to a version',
    shotSubject: (numbers: string) => `Shot ${numbers}`,
    motionSubject: (id: string) => `Motion ${id}`,
    andMore: (shown: string, total: number) => `${shown} and ${total - 2} more`,
  },
})
