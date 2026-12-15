import { bilingual } from '@dfs/contracts'

export const fileActionsCopy = bilingual({
  zh: {
    running: '正在加入素材库',
    stored: '已在素材库',
    added: '已加入素材库',
    addedMany: (added: number, stored: number) =>
      stored ? `已加入素材库 ${added} 个，${stored} 个原已在库` : `已加入素材库 ${added} 个`,
    some: (done: number, refused: number) => `${done} 个已在素材库，${refused} 个没加入`,
    none: '没有加入素材库',
    stopped: (added: number) => (added ? `已停止，加入了 ${added} 个` : '已停止'),
    progress: (done: string, total: string) => `${done} / ${total}`,
    nth: (at: number, total: number, sizes: string) => `第 ${at} / ${total} 个 · ${sizes}`,
    problem: (name: string, reason: string) => `${name}：${reason}`,
    more: (count: number) => `还有 ${count} 个`,
  },
  en: {
    running: 'Adding to asset library',
    stored: 'In asset library',
    added: 'Added to asset library',
    addedMany: (added: number, stored: number) =>
      stored ? `Added ${added} to asset library, ${stored} already there` : `Added ${added} to asset library`,
    some: (done: number, refused: number) => `${done} in asset library, ${refused} not added`,
    none: 'Not added to asset library',
    stopped: (added: number) => (added ? `Stopped, ${added} added` : 'Stopped'),
    progress: (done: string, total: string) => `${done} / ${total}`,
    nth: (at: number, total: number, sizes: string) => `${at} of ${total} · ${sizes}`,
    problem: (name: string, reason: string) => `${name}: ${reason}`,
    more: (count: number) => `${count} more`,
  },
})
