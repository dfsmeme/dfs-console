import { bilingual } from '@dfs/contracts'

export const effectsServiceCopy = bilingual({
  zh: {
    newEffect: '新效果',
    linkTooLong: '链接太长',
    httpOnly: (link: string | number | null | undefined) => `只收 http、https 的链接：${link}`,
    notLink: (link: string | number | null | undefined) => `不是链接：${link}`,
    tooManyLinks: (EFFECT_LINKS_LIMIT: string | number | null | undefined) => `链接最多 ${EFFECT_LINKS_LIMIT} 个`,
    pastedTooLong: (EFFECT_PASTED_LIMIT: string | number | null | undefined) =>
      `贴的文字最多 ${EFFECT_PASTED_LIMIT} 字`,
    needSource: '给一个链接、一段文字或一个文件',
    tooManyOriginals: (EFFECT_ORIGINALS_LIMIT: string | number | null | undefined) =>
      `原件最多 ${EFFECT_ORIGINALS_LIMIT} 个`,
    originalsLimit: (
      EFFECT_ORIGINALS_LIMIT: string | number | null | undefined,
      _000_000: string | number | null | undefined,
    ) => `原件最多 ${EFFECT_ORIGINALS_LIMIT} 个、${_000_000} MB`,
    demoWindow: '效果演示',
  },
  en: {
    newEffect: 'New effect',
    linkTooLong: 'The link is too long',
    httpOnly: (link: string | number | null | undefined) => `Only http and https links are accepted: ${link}`,
    notLink: (link: string | number | null | undefined) => `Not a link: ${link}`,
    tooManyLinks: (EFFECT_LINKS_LIMIT: string | number | null | undefined) => `Up to ${EFFECT_LINKS_LIMIT} links`,
    pastedTooLong: (EFFECT_PASTED_LIMIT: string | number | null | undefined) =>
      `Pasted text can be up to ${EFFECT_PASTED_LIMIT} characters`,
    needSource: 'Give a link, some text or a file',
    tooManyOriginals: (EFFECT_ORIGINALS_LIMIT: string | number | null | undefined) =>
      `Up to ${EFFECT_ORIGINALS_LIMIT} originals`,
    originalsLimit: (
      EFFECT_ORIGINALS_LIMIT: string | number | null | undefined,
      _000_000: string | number | null | undefined,
    ) => `Up to ${EFFECT_ORIGINALS_LIMIT} originals, ${_000_000} MB`,
    demoWindow: 'Effect demo',
  },
})
