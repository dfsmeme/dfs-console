export function clipText(text: string, limit: number) {
  const chars = [...text]
  return chars.length > limit ? `${chars.slice(0, Math.max(0, limit - 1)).join('')}…` : text
}

export const WRAP_AT_PUNCTUATION = '[overflow-wrap:anywhere] [word-break:keep-all]'
