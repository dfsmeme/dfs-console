import { bilingual } from '@dfs/contracts'

export const selectionCopy = bilingual({
  zh: {
    quoted: (TITLE_TEXT_CHARS: string | number | null | undefined) => `「${TITLE_TEXT_CHARS}」`,
    picked: (layer: string | number | null | undefined, text: string | number | null | undefined) =>
      `选中 · ${layer}${text}`,
    component: '合成的组件',
    onlyOne: '仅一层',
    innermost: '最内层',
    outermost: '最外层',
    layerN: (value: string | number | null | undefined) => `由内向外第 ${value} 层`,
  },
  en: {
    quoted: (TITLE_TEXT_CHARS: string | number | null | undefined) => `"${TITLE_TEXT_CHARS}"`,
    picked: (layer: string | number | null | undefined, text: string | number | null | undefined) =>
      `Selected · ${layer}${text}`,
    component: 'Composition component',
    onlyOne: 'Only layer',
    innermost: 'Innermost',
    outermost: 'Outermost',
    layerN: (value: string | number | null | undefined) => `Layer ${value} from inside`,
  },
})
