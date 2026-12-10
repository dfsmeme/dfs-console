import { bilingual } from '@dfs/contracts'

export const rendersCopy = bilingual({
  zh: {
    playCopy: (out: string | number | null | undefined) => `工程中的 ${out} 已不存在，播放素材库中的副本`,
    retroTitle: (name: string | number | null | undefined) => `复盘 · ${name}`,
    needName: '请填写成片名',
    noMp4: '成片名无需带 .mp4',
    badName: '仅限字母、数字、_、-、.，以字母或数字开头，最多 80 个字符',
    exists: (name: string | number | null | undefined) => `out/ 中已有 ${name}.mp4，请更换名称`,
  },
  en: {
    playCopy: (out: string | number | null | undefined) =>
      `${out} no longer exists in the project. Playing the copy in the asset library`,
    retroTitle: (name: string | number | null | undefined) => `Retrospective · ${name}`,
    needName: 'Enter an output name',
    noMp4: "The output name doesn't need .mp4",
    badName: 'Only letters, digits, _, - and ., starting with a letter or digit, up to 80 characters',
    exists: (name: string | number | null | undefined) => `out/ already has ${name}.mp4. Choose another name`,
  },
})
