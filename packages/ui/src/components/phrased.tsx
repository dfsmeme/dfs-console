import { phrases } from '../lib/phrases'

function pieces(text: string) {
  let at = 0
  return phrases(text).map((phrase) => {
    const piece = { phrase, at }
    at += phrase.length
    return piece
  })
}

export function Phrased({ text }: { text: string }) {
  return pieces(text).map((piece) => (
    <span key={piece.at} className="inline-block">
      {piece.phrase}
    </span>
  ))
}
