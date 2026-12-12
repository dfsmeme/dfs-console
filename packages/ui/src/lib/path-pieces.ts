export function pathPieces(path: string) {
  let end = 0
  return (path.match(/[^/]*\/+|[^/]+$/g) ?? []).map((text) => {
    end += text.length
    return { text, end }
  })
}

const PATH = /[\w.~@+-]*(?:\/[\w.~@+-]+)+\/?/g
const CLOSING = /^[\uff09)\u300d\u300f\u300b\u3011\]\uff0c\u3002\u3001\uff1a\uff1b\uff01\uff1f,.:;!?]+/

export function textPieces(text: string) {
  const out: { text: string; path: boolean; tail: string; end: number }[] = []
  let at = 0
  for (const match of text.matchAll(PATH)) {
    if (match.index < at) continue
    if (match.index > at) out.push({ text: text.slice(at, match.index), path: false, tail: '', end: match.index })
    at = match.index + match[0].length
    const tail = CLOSING.exec(text.slice(at))?.[0] ?? ''
    at += tail.length
    out.push({ text: match[0], path: true, tail, end: at })
  }
  if (at < text.length) out.push({ text: text.slice(at), path: false, tail: '', end: text.length })
  return out
}
