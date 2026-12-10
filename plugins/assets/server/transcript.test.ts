import { describe, expect, it } from 'vitest'
import { type SpeechPiece, sentencesOf, sentencesOfPiece } from './transcript.ts'

function piece(start: number, end: number, text: string): SpeechPiece {
  const tokens = [...text]
  return { start, end, text, tokens, timestamps: tokens.map((_, at) => start + 0.1 + at * 0.2) }
}

describe('转写的句子', () => {
  it('按句末标点切，起点是第一个字，终点是下一句的起点或这段的结束', () => {
    const sentences = sentencesOfPiece(piece(1, 3, '你好。再见！'))
    expect(sentences.map(({ text, start, end }) => ({ text, start, end }))).toEqual([
      { text: '你好。', start: 1.1, end: 1.7 },
      { text: '再见！', start: 1.7, end: 3 },
    ])
  })

  it('逐字只有起点，不含标点', () => {
    const [sentence] = sentencesOfPiece(piece(0, 2, '好，AI。'))
    expect(sentence?.words).toEqual([
      { text: '好', start: 0.1 },
      { text: 'A', start: 0.5 },
      { text: 'I', start: 0.7 },
    ])
  })

  it('没有句末标点的一段整段是一句，终点是这段的结束', () => {
    expect(sentencesOfPiece(piece(4, 6.5, '接着交给这个'))).toMatchObject([{ start: 4.1, end: 6.5 }])
  })

  it('字和时间对不上时整段一句、没有逐字时间；空段跳过', () => {
    const odd: SpeechPiece = { start: 2, end: 4, text: '你好', tokens: ['你'], timestamps: [2.1] }
    expect(sentencesOf([odd, piece(5, 6, '  ')])).toEqual([{ start: 2, end: 4, text: '你好', words: [] }])
  })

  it('几段连起来，每段各自切句', () => {
    expect(sentencesOf([piece(0, 1, '一。'), piece(3, 4, '二。三')]).map((sentence) => sentence.text)).toEqual([
      '一。',
      '二。',
      '三',
    ])
  })
})
