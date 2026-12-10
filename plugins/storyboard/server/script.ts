import type { PanelLine } from '@dfs/contracts'

const SENTENCE_END = /(?<=[\u3002\uff01\uff1f!?\uff1b;…])|\n/
const IGNORED = /[\s\p{P}\p{S}]/gu

export function bareText(text: string) {
  return text.replace(IGNORED, '').toLowerCase()
}

export function scriptSentences(script: string): string[] {
  return script
    .split(SENTENCE_END)
    .map((sentence) => sentence.trim())
    .filter((sentence) => bareText(sentence) !== '')
}

export function unplacedSentences(script: string, panels: readonly { lines: readonly Pick<PanelLine, 'text'>[] }[]) {
  const voice = bareText(panels.flatMap((panel) => panel.lines.map((line) => line.text)).join(''))
  return scriptSentences(script).filter((sentence) => !voice.includes(bareText(sentence)))
}
