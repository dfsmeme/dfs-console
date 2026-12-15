import { bilingual } from '@dfs/contracts'

export const itemDialogsCopy = bilingual({
  zh: {
    history: (title: string | number | null | undefined) => `历史版本 · ${title}`,
    onlyOne: '只有一个版本',
    visual: (visual: string | number | null | undefined) => `画面描述：${visual}`,
    notes: (notes: string | number | null | undefined) => `备注：${notes}`,
    materialsOf: (code: string) => `关联素材 · ${code}`,
    voice: (text: string) => `口播：${text || '无'}`,
  },
  en: {
    history: (title: string | number | null | undefined) => `Version history · ${title}`,
    onlyOne: 'Only one version',
    visual: (visual: string | number | null | undefined) => `Visual description: ${visual}`,
    notes: (notes: string | number | null | undefined) => `Notes: ${notes}`,
    materialsOf: (code: string) => `Linked materials · ${code}`,
    voice: (text: string) => `Voiceover: ${text || 'none'}`,
  },
})
