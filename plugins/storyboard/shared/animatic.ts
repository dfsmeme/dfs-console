const HAN = /[\u3400-\u9fff\uf900-\ufaff]/g
const WORD = /[A-Za-z0-9]+(?:[.'][A-Za-z0-9]+)*/g

export const CHARS_PER_SECOND = 4.5
export const WORD_CHARS = 2

export function spokenChars(text: string) {
  return (text.match(HAN)?.length ?? 0) + (text.match(WORD)?.length ?? 0) * WORD_CHARS
}

export function voiceSeconds(text: string) {
  const chars = spokenChars(text)
  return chars ? Math.max(0.5, Math.round((chars / CHARS_PER_SECOND) * 10) / 10) : null
}

export interface SpokenLine {
  text: string
  take?: { start: number; end: number } | undefined
}

export function linesSeconds(lines: readonly SpokenLine[]) {
  let taken = 0
  let hasTake = false
  const rest: string[] = []
  for (const line of lines) {
    if (line.take) {
      taken += line.take.end - line.take.start
      hasTake = true
    } else rest.push(line.text)
  }
  const guess = voiceSeconds(rest.join('\n'))
  if (!hasTake) return guess
  return Math.round((taken + (guess ?? 0)) * 10 + 1e-6) / 10
}
