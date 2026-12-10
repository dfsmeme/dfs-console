const MARKDOWN_LEAD = /^\s{0,3}(?:#{1,6}\s+|>\s*|[-*+]\s+|\d+[.)]\s+)/

function plainLine(line: string) {
  return line
    .replace(MARKDOWN_LEAD, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|`|~~)/g, '')
    .replace(/(^|[^\w])[*_]([^*_]+)[*_](?=$|[^\w])/g, '$1$2')
    .trim()
}

export function firstSentence(text: string) {
  const line = text
    .split('\n')
    .map(plainLine)
    .find((candidate) => candidate && !/^(```|---|\|)/.test(candidate))
  if (!line) return ''
  const end = line.search(/[\u3002\uff01\uff1f!?]|\.(?:\s|$)/)
  return end === -1 ? line : line.slice(0, end + 1)
}
