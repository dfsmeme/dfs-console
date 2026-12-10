import { bilingual } from '@dfs/contracts'

export const itemDialogsCopy = bilingual({
  zh: {
    editText: '修改关键帧文字',
    changeImage: '更换关键帧图片',
    picked: (name: string | number | null | undefined) => `选中：${name}`,
    whole: '整张',
    panel: (value: string | number | null | undefined) => `第 ${value} 条`,
    history: (title: string | number | null | undefined) => `历史版本 · ${title}`,
    onlyOne: '只有一个版本',
    noKeyframe: '此版本暂无关键帧',
    visual: (visual: string | number | null | undefined) => `画面描述：${visual}`,
    notes: (notes: string | number | null | undefined) => `备注：${notes}`,
    materialsOf: (value: string | number | null | undefined) => `关联素材 · 第 ${value} 条`,
    styleOf: (value: string | number | null | undefined) => `风格 · 第 ${value} 条`,
    labelPanel: (label: string | number | null | undefined, value: string | number | null | undefined) =>
      `${label}（第 ${value} 条）`,
    voice: (text: string) => `口播：${text || '无'}`,
  },
  en: {
    editText: 'Edit keyframe text',
    changeImage: 'Change keyframe image',
    picked: (name: string | number | null | undefined) => `Selected: ${name}`,
    whole: 'Whole frame',
    panel: (value: string | number | null | undefined) => `Panel ${value}`,
    history: (title: string | number | null | undefined) => `Version history · ${title}`,
    onlyOne: 'Only one version',
    noKeyframe: 'No keyframe in this version',
    visual: (visual: string | number | null | undefined) => `Visual description: ${visual}`,
    notes: (notes: string | number | null | undefined) => `Notes: ${notes}`,
    materialsOf: (value: string | number | null | undefined) => `Linked materials · panel ${value}`,
    styleOf: (value: string | number | null | undefined) => `Style · panel ${value}`,
    labelPanel: (label: string | number | null | undefined, value: string | number | null | undefined) =>
      `${label} (panel ${value})`,
    voice: (text: string) => `Voiceover: ${text || 'none'}`,
  },
})
