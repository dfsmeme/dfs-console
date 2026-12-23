import { styleSummaryText } from './style-tiers.ts'

export function firstSentence(text: string, limit = 80) {
  const flat = text.replace(/\s+/g, ' ').trim()
  const end = flat.search(/[\u3002\uff01\uff1f!?]|\.(\s|$)/)
  const sentence = end >= 0 ? flat.slice(0, end + 1) : flat
  return sentence.length > limit ? `${sentence.slice(0, limit)}…` : sentence
}

const STOCK_OPENING =
  /^\u7167\u300c[^\u300d]*\u300d\u8fd9\u79cd\u98ce\u683c[^\uff1a:\u3002\uff01\uff1f!?\n]*[\uff1a:\u3002\uff01\uff1f!?]?\s*/

const ENDS_WITH_MARK = /[\p{P}]$/u

function joinLines(text: string) {
  return text
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .reduce((joined, line) => `${joined}${ENDS_WITH_MARK.test(joined) ? ' ' : ' · '}${line}`)
}

export function lookSummary(text: string, limit = 80) {
  const whole = styleSummaryText(text).trim().replace(STOCK_OPENING, '')
  return whole ? firstSentence(joinLines(whole), limit) : ''
}
