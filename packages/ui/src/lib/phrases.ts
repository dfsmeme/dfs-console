const BREAK = /(?<=[\uff0c\uff1b\u3002\uff1a\u3001\uff01\uff1f])|(?=\uff08)/u

export function phrases(text: string) {
  return text.split(BREAK).filter(Boolean)
}
