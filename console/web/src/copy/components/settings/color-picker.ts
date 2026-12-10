import { bilingual } from '@dfs/contracts'

export const colorPickerCopy = bilingual({
  zh: {
    saturationOf: (label: string | number | null | undefined) => `${label}的饱和度`,
    saturation: (value: string | number | null | undefined) => `饱和度 ${value}%`,
    valueOf: (label: string | number | null | undefined) => `${label}的明度`,
    value: (value: string | number | null | undefined) => `明度 ${value}%`,
    areaOf: (label: string | number | null | undefined) => `${label}的饱和度和明度`,
    keysHint: '方向键调节，Shift 加大步长，Home 和 End 跳至最小和最大值，Tab 在饱和度和明度之间切换',
  },
  en: {
    saturationOf: (label: string | number | null | undefined) => `${label} saturation`,
    saturation: (value: string | number | null | undefined) => `Saturation ${value}%`,
    valueOf: (label: string | number | null | undefined) => `${label} brightness`,
    value: (value: string | number | null | undefined) => `Brightness ${value}%`,
    areaOf: (label: string | number | null | undefined) => `${label} saturation and brightness`,
    keysHint:
      'Arrow keys adjust, Shift takes bigger steps, Home and End jump to min and max, Tab switches between saturation and brightness',
  },
})
