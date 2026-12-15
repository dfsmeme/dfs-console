import { copyOf } from '@dfs/contracts'
import { reviewInstructions } from '../agent-text/review'
export function reviewId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function reviewOrder() {
  return copyOf(reviewInstructions).order
}
