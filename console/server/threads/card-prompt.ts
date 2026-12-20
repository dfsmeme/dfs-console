import { type Language, type PickInfo, VIEW_IMAGE_LIMIT } from '@dfs/contracts'
import { instructionsAgentText } from '../agent-text/threads/instructions.ts'
import { pickDetails, pickPrompt } from './pick-prompt.ts'

export interface PromptCard {
  title: string
  text: string
  pick: PickInfo | null
  firstImage: number
  imageCount: number
  omittedImages: number
  request: string | null
}

function imageRange(card: PromptCard, language: Language) {
  const text = instructionsAgentText[language].cards
  if (!card.imageCount) return null
  if (card.imageCount === 1) return text.oneImage(card.firstImage)
  return text.images(card.firstImage, card.firstImage + card.imageCount - 1)
}

function cardImageNote(card: PromptCard, language: Language) {
  const text = instructionsAgentText[language].cards
  const range = imageRange(card, language)
  const attached = range ? (card.pick ? text.pickImage(range) : text.cardImage(range)) : ''
  const omitted = card.omittedImages ? text.omitted(card.omittedImages, VIEW_IMAGE_LIMIT) : ''
  return [attached, omitted].filter(Boolean).join(language === 'en' ? ' ' : '') || null
}

function singleCardPrompt(card: PromptCard, words: string, language: Language) {
  if (!card.pick) return [card.text, words].filter(Boolean).join('\n\n')
  const withImage = card.imageCount > 0
  if (!words) return pickPrompt(card.pick, card.text, withImage, null, language)
  return pickPrompt(card.pick, words, withImage, card.text, language)
}

export function cardsPrompt(cards: PromptCard[], words: string, language: Language = 'zh') {
  const text = instructionsAgentText[language].cards
  const [only] = cards
  if (cards.length === 1 && only) return singleCardPrompt(only, words, language)
  const lines = [text.header(cards.length)]
  if (cards.some((card) => card.pick)) lines.push(instructionsAgentText[language].pick.source)
  cards.forEach((card, index) => {
    lines.push('', text.cardTitle(index + 1, card.title))
    const imageNote = cardImageNote(card, language)
    if (card.pick) {
      lines.push(...pickDetails(card.pick, imageNote, language))
      if (card.text !== card.title) lines.push(text.pickNote, card.text)
    } else {
      lines.push(card.text)
      if (imageNote) lines.push(imageNote)
    }
    if (card.request) lines.push(text.request, card.request)
  })
  lines.push('')
  if (words) lines.push(text.words, words)
  else lines.push(text.noWords)
  return lines.join('\n')
}
