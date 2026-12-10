import { bilingual } from '@dfs/contracts'

export const accentColorPickerCopy = bilingual({
  zh: {
    accent: '强调色',
    hue: '强调色的色相',
    hex: '强调色的十六进制值',
    useColor: '使用此颜色',
    accentOf: (name: string | number | null | undefined, normalized: string | number | null | undefined) =>
      `${name} 的强调色：${normalized}`,
    chooseFor: (name: string | number | null | undefined) => `选择 ${name} 的强调色`,
    choose: '选择颜色',
    clear: '清除颜色',
  },
  en: {
    accent: 'Accent color',
    hue: 'Accent hue',
    hex: 'Accent hex value',
    useColor: 'Use this color',
    accentOf: (name: string | number | null | undefined, normalized: string | number | null | undefined) =>
      `Accent color for ${name}: ${normalized}`,
    chooseFor: (name: string | number | null | undefined) => `Choose accent color for ${name}`,
    choose: 'Choose color',
    clear: 'Clear color',
  },
})
