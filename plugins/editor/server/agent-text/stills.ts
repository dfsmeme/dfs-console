import { bilingual } from '@dfs/contracts'

export const stillsText = bilingual({
  zh: {
    k6: (width: unknown, height: unknown, fps: unknown, v3: unknown) =>
      `合成 index.html（根合成，${width}×${height}，${fps} fps${v3}）`,
    k5: (id: unknown, width: unknown, height: unknown, fps: unknown, durationInFrames: unknown, round: unknown) =>
      `合成 ${id}（${width}×${height}，${fps} fps，共 ${durationInFrames} 帧，${round} 秒）`,
    k4: 'HyperFrames 工程只有根合成 index.html，不用写 composition',
    k3: (round: unknown) => `，${round} 秒`,
    k2: '合成 index.html（根合成）',
    k1: (value: unknown, round: unknown) => `第 ${value} 秒超出片长（共 ${round} 秒）`,
    k0: '没截到',
  },
  en: {
    k6: (width: unknown, height: unknown, fps: unknown, v3: unknown) =>
      `Composition index.html (root composition, ${width}×${height}, ${fps} fps${v3})`,
    k5: (id: unknown, width: unknown, height: unknown, fps: unknown, durationInFrames: unknown, round: unknown) =>
      `Composition ${id} (${width}×${height}, ${fps} fps, ${durationInFrames} frames, ${round} s)`,
    k4: 'A HyperFrames engine has only the root composition index.html; leave out composition',
    k3: (round: unknown) => `, ${round} s`,
    k2: 'Composition index.html (root composition)',
    k1: (value: unknown, round: unknown) => `Second ${value} is past the end of the video (${round} s long)`,
    k0: 'Nothing captured',
  },
})
