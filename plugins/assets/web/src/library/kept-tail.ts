const TAIL_WIDTH = 12
const SPLIT_FROM = 18

function widthOf(char: string) {
  return (char.codePointAt(0) ?? 0) > 0x2e7f ? 2 : 1
}

const FOLDER_TAIL_WIDTH = 6
const FOLDER_SPLIT_FROM = 24

export function splitTail(text: string, tail = TAIL_WIDTH, from = SPLIT_FROM): [string, string] {
  const chars = Array.from(text)
  if (chars.reduce((sum, char) => sum + widthOf(char), 0) <= from) return [text, '']
  let at = chars.length
  let width = 0
  while (at > 0) {
    const next = widthOf(chars[at - 1] ?? '')
    if (width + next > tail) break
    width += next
    at -= 1
  }
  const end = chars.slice(at).join('')
  const boundary = end.search(/[ _-](?=[^ ._-]+\.[^.]+$)/u)
  if (tail === TAIL_WIDTH && boundary > 0 && !/[ _-]$/u.test(chars[at - 1] ?? '')) {
    const suffix = end.slice(boundary + 1)
    return [text.slice(0, -suffix.length), suffix]
  }
  return [chars.slice(0, at).join(''), end]
}

export function splitFolderName(name: string) {
  return splitTail(name, FOLDER_TAIL_WIDTH, FOLDER_SPLIT_FROM)
}

export function splitLastFolder(path: string): [string, string] {
  const slash = path.lastIndexOf('/')
  return slash < 0 ? [path, ''] : [path.slice(0, slash), path.slice(slash)]
}
