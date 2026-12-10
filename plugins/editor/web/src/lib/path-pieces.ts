const NO_BREAK_SPACE = ' '
const WORD_JOINER = '⁠'

export function pathPieces(path: string) {
  let end = 0
  return (path.match(/[^/]*\/+|[^/]+$/g) ?? []).map((text) => {
    end += text.length
    return { text, end }
  })
}

function joinEnd(text: string) {
  if (!text) return text
  return /\s$/.test(text) ? `${text.trimEnd()}${NO_BREAK_SPACE}` : `${text}${WORD_JOINER}`
}

function joinStart(text: string) {
  if (!text) return text
  return /^\s/.test(text) ? `${NO_BREAK_SPACE}${text.trimStart()}` : `${WORD_JOINER}${text}`
}

export function aroundPath(text: string, path: string) {
  const at = path ? text.indexOf(path) : -1
  if (at < 0) return null
  return { before: joinEnd(text.slice(0, at)), after: joinStart(text.slice(at + path.length)) }
}
