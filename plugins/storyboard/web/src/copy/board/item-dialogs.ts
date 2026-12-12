import { bilingual } from '@dfs/contracts'

export const itemDialogsCopy = bilingual({
  zh: {
    panel: (value: string | number | null | undefined) => `第 ${value} 条`,
    history: (title: string | number | null | undefined) => `历史版本 · ${title}`,
    onlyOne: '只有一个版本',
    visual: (visual: string | number | null | undefined) => `画面描述：${visual}`,
    notes: (notes: string | number | null | undefined) => `备注：${notes}`,
    materialsOf: (value: string | number | null | undefined) => `关联素材 · 第 ${value} 条`,
    voice: (text: string) => `口播：${text || '无'}`,
  },
  en: {
    panel: (value: string | number | null | undefined) => `Panel ${value}`,
    history: (title: string | number | null | undefined) => `Version history · ${title}`,
    onlyOne: 'Only one version',
    visual: (visual: string | number | null | undefined) => `Visual description: ${visual}`,
    notes: (notes: string | number | null | undefined) => `Notes: ${notes}`,
    materialsOf: (value: string | number | null | undefined) => `Linked materials · panel ${value}`,
    voice: (text: string) => `Voiceover: ${text || 'none'}`,
  },
})
