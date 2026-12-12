import { copyOf, type Language } from '@dfs/contracts'
import { continueTextCopy } from './copy/continue-text.ts'

export function continueText(language?: Language) {
  return copyOf(continueTextCopy, language).text
}
