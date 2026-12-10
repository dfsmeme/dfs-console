import { bilingual } from '@dfs/contracts'

export const handoffCopy = bilingual({
  zh: {
    limit: (HANDOFF_CARD_LIMIT: string | number | null | undefined) =>
      `输入框上方最多 ${HANDOFF_CARD_LIMIT} 张卡片：请先发送或删除一张`,
    pickLabel: (name: string | number | null | undefined, text: string | number | null | undefined) =>
      `${name}「${text}」`,
    limitReached: (HANDOFF_CARD_LIMIT: string | number | null | undefined) =>
      `已达 ${HANDOFF_CARD_LIMIT} 张卡片上限：请先发送或删除一张`,
    cards: (cardsCount: number) => `${cardsCount} 张卡片`,
    tooManyImages: (images: string | number | null | undefined, VIEW_IMAGE_LIMIT: string | number | null | undefined) =>
      `截图共 ${images} 张，超出上限，只发送最新的 ${VIEW_IMAGE_LIMIT} 张`,
  },
  en: {
    limit: (HANDOFF_CARD_LIMIT: string | number | null | undefined) =>
      `Up to ${HANDOFF_CARD_LIMIT} cards above the input. Send or remove one first`,
    pickLabel: (name: string | number | null | undefined, text: string | number | null | undefined) =>
      `${name} "${text}"`,
    limitReached: (HANDOFF_CARD_LIMIT: string | number | null | undefined) =>
      `Reached the ${HANDOFF_CARD_LIMIT}-card limit. Send or remove one first`,
    cards: (cardsCount: number) => `${cardsCount} ${cardsCount === 1 ? 'card' : 'cards'}`,
    tooManyImages: (images: string | number | null | undefined, VIEW_IMAGE_LIMIT: string | number | null | undefined) =>
      `${images} screenshots is over the limit. Only the latest ${VIEW_IMAGE_LIMIT} are sent`,
  },
})
