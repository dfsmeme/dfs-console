import { bilingual } from '@dfs/contracts'

export const renderSettingsCopy = bilingual({
  zh: {
    needObject: '出片要求须为对象',
    badResolution: (value: string | number | null | undefined) => `分辨率只能是原样（null）或 ${value}（短边的像素）`,
    badFps: (value: string | number | null | undefined) => `帧率只能是引擎默认（null）或 ${value}`,
    badQuality: (value: string | number | null | undefined) => `画质只能是引擎默认（null）或 ${value}`,
    badLoudness: (LOUDNESS_MIN: string | number | null | undefined, LOUDNESS_MAX: string | number | null | undefined) =>
      `响度只能是不处理（null）或 ${LOUDNESS_MIN} 到 ${LOUDNESS_MAX} 之间的 LUFS`,
  },
  en: {
    needObject: 'Render settings must be an object',
    badResolution: (value: string | number | null | undefined) =>
      `Resolution can only be original (null) or ${value} (short side in pixels)`,
    badFps: (value: string | number | null | undefined) =>
      `Frame rate can only be the engine default (null) or ${value}`,
    badQuality: (value: string | number | null | undefined) =>
      `Quality can only be the engine default (null) or ${value}`,
    badLoudness: (LOUDNESS_MIN: string | number | null | undefined, LOUDNESS_MAX: string | number | null | undefined) =>
      `Loudness can only be off (null) or ${LOUDNESS_MIN} to ${LOUDNESS_MAX} LUFS`,
  },
})
