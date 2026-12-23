import { CLAUDE_SUBSCRIPTION } from '../edition.ts'

export const personalCopy = {
  zh: {
    terminal: CLAUDE_SUBSCRIPTION ? '终端里的登录' : '',
  },
  en: {
    terminal: CLAUDE_SUBSCRIPTION ? 'Terminal sign-in' : '',
  },
}
