import { bilingual } from '@dfs/contracts'

export const draftCopy = bilingual({
  zh: {
    tooLong: (STYLE_SECTION_LIMIT: string | number | null | undefined, itemCount: string | number | null | undefined) =>
      `最多 ${STYLE_SECTION_LIMIT} 个字，当前 ${itemCount} 个`,
    captionTooLong: (CAPTION_LIMIT: string | number | null | undefined) => `最多 ${CAPTION_LIMIT} 个字`,
    nameTooLong: (STYLE_NAME_LIMIT: string | number | null | undefined) => `名字最多 ${STYLE_NAME_LIMIT} 个字`,
  },
  en: {
    tooLong: (STYLE_SECTION_LIMIT: string | number | null | undefined, itemCount: string | number | null | undefined) =>
      `Up to ${STYLE_SECTION_LIMIT} characters, currently ${itemCount}`,
    captionTooLong: (CAPTION_LIMIT: string | number | null | undefined) => `Up to ${CAPTION_LIMIT} characters`,
    nameTooLong: (STYLE_NAME_LIMIT: string | number | null | undefined) =>
      `Name can be up to ${STYLE_NAME_LIMIT} characters`,
  },
})
