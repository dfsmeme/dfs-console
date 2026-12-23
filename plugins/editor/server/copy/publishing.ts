import { bilingual } from '@dfs/contracts'

export const publishingCopy = bilingual({
  zh: {
    noRender: '未找到这一次成片，出片完成后再试',
    noCover: '封面已不存在，请刷新',
    noItem: '这一项已不存在，请刷新',
    badChange: '修改的内容不完整或超出长度',
    badImage: '仅支持 PNG、JPEG 和 WebP 图片，不超过 32 MiB',
    readFailed: '图片无法读取，文件可能已损坏',
    wrongRatio: (ratio: string, width: number, height: number) =>
      `图片为 ${width}×${height}，与 ${ratio} 相差过大，裁切会丢失内容`,
    tooSmall: (width: number, height: number, needed: string) =>
      `图片为 ${width}×${height}，低于 ${needed}，放大后会模糊`,
    ratioNotNeeded: (ratio: string) => `此成片不需要 ${ratio} 封面`,
    needMaster: (ratio: string) => `${ratio} 封面须以本次成片的 3:4 主图为底图，缺少有效的 from`,
    masterHasFrom: '3:4 是主图，不填写 from',
    outside: '图片须位于本项目内，或为 Codex 原生生图保存的文件',
    notGenerated: '无法确认图片由本项目会话中的 Codex 原生生成，未保存',
    broken: '发布准备的记录已损坏，未做改动',
  },
  en: {
    noRender: 'This render was not found. Try again once rendering finishes',
    noCover: 'The cover no longer exists. Refresh the page',
    noItem: 'This item no longer exists. Refresh the page',
    badChange: 'The edit is incomplete or too long',
    badImage: 'Only PNG, JPEG and WebP images up to 32 MiB are supported',
    readFailed: "Can't read the image. The file may be damaged",
    wrongRatio: (ratio: string, width: number, height: number) =>
      `The image is ${width}×${height}, too far from ${ratio}. Cropping would lose content`,
    tooSmall: (width: number, height: number, needed: string) =>
      `The image is ${width}×${height}, below ${needed}, and would look blurry when enlarged`,
    ratioNotNeeded: (ratio: string) => `This render doesn't need a ${ratio} cover`,
    needMaster: (ratio: string) =>
      `A ${ratio} cover must be based on a 3:4 master of this render, and "from" is missing or invalid`,
    masterHasFrom: '3:4 is the master, so leave "from" out',
    outside: 'The image must be inside this project, or a file saved by native Codex image generation',
    notGenerated:
      "Can't confirm that native Codex image generation in this project made the image, so it was not saved",
    broken: 'The publishing record is damaged, so nothing was changed',
  },
})
