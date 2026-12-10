import { copyOf } from '@dfs/contracts'
import { codexAuthCopy } from './copy/codex-auth.ts'
export const CODEX_USAGE_URL = 'https://chatgpt.com/settings/usage'
export function codexUsageLimit() {
  return copyOf(codexAuthCopy).usageLimit
}

export function codexTurnExpired() {
  return copyOf(codexAuthCopy).expiredMidTurn
}

export function codexApiKeyRejected() {
  return copyOf(codexAuthCopy).keyRejected401
}

export function codexForkedNotice() {
  return copyOf(codexAuthCopy).switched
}

export function codexErrorLink(text: string): 'settings' | 'usage' | null {
  const both = [codexAuthCopy.zh, codexAuthCopy.en]
  if (both.some((copy) => text.includes(copy.usageLimit.slice(0, 16)))) return 'usage'
  if (both.some((copy) => [copy.signedOut, copy.loginLost, copy.keyRejected].some((prefix) => text.includes(prefix))))
    return 'settings'
  return null
}
