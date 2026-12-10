export interface SpeechPiece {
  start: number
  end: number
  text: string
  tokens: string[]
  timestamps: number[]
}

export const SAMPLE_RATE = 16000

export interface WorkerJob {
  file: string
  model: string
  tokens: string
  vad: string
  threads: number
}

export type WorkerMessage =
  | { type: 'loaded' }
  | { type: 'progress'; seconds: number }
  | { type: 'done'; pieces: SpeechPiece[]; seconds: number }
  | { type: 'failed'; error: string }

export function decodeArgs(file: string) {
  return ['-v', 'error', '-nostdin', '-i', file, '-vn', '-ac', '1', '-ar', String(SAMPLE_RATE), '-f', 'f32le', '-']
}

export interface TranscriptWord {
  text: string
  start: number
}

export interface TranscriptSentence {
  start: number
  end: number
  text: string
  words: TranscriptWord[]
}

const SENTENCE_END = /[\u3002\uff01\uff1f!?…]$/
const PUNCTUATION = /^[\p{P}\p{S}\s]*$/u

function seconds(value: number) {
  return Math.round(value * 100) / 100
}

function isPunctuation(token: string) {
  return PUNCTUATION.test(token)
}

function wholePiece(piece: SpeechPiece): TranscriptSentence {
  return { start: seconds(piece.start), end: seconds(piece.end), text: piece.text.trim(), words: [] }
}

export function sentencesOfPiece(piece: SpeechPiece): TranscriptSentence[] {
  if (!piece.text.trim()) return []
  const aligned =
    piece.tokens.length > 0 && piece.tokens.length === piece.timestamps.length && piece.tokens.join('') === piece.text
  if (!aligned) return [wholePiece(piece)]
  const groups: { tokens: string[]; times: number[] }[] = []
  let current: { tokens: string[]; times: number[] } = { tokens: [], times: [] }
  piece.tokens.forEach((token, at) => {
    current.tokens.push(token)
    current.times.push(piece.timestamps[at] as number)
    if (SENTENCE_END.test(token.trim())) {
      groups.push(current)
      current = { tokens: [], times: [] }
    }
  })
  if (current.tokens.length) groups.push(current)
  const sentences = groups
    .map((group) => {
      const words = group.tokens
        .map((token, at) => ({ text: token.trim(), start: seconds(group.times[at] as number) }))
        .filter((word) => word.text && !isPunctuation(word.text))
      return { text: group.tokens.join('').trim(), words }
    })
    .filter((sentence) => sentence.words.length > 0)
  return sentences.map((sentence, at) => {
    const start = sentence.words[0]?.start ?? seconds(piece.start)
    const next = sentences[at + 1]?.words[0]?.start
    return { start, end: next ?? seconds(Math.max(piece.end, start)), text: sentence.text, words: sentence.words }
  })
}

export function sentencesOf(pieces: readonly SpeechPiece[]): TranscriptSentence[] {
  return pieces.flatMap(sentencesOfPiece)
}
