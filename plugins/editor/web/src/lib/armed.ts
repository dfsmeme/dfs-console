import { copyOf } from '@dfs/contracts'
import { armedCopy } from '../copy/lib/armed'
export const ARMED_MS = 5000

export function secondsLeft(armedAt: number, now: number, ms = ARMED_MS) {
  return Math.max(0, Math.ceil((armedAt + ms - now) / 1000))
}

export function armedLabel(action: string, left: number) {
  return left > 0 ? copyOf(armedCopy).confirmLeft(action, left) : copyOf(armedCopy).confirm(action)
}
